use axum::{
    Router,
    body::{Body, Bytes, to_bytes},
    extract::State,
    http::{Request, Response, header},
};
use http_body::{Body as HttpBody, Frame, SizeHint};
use rustbucket::{
    admission::{Budget, Permit},
    config::{Config, Limits},
    errors::{self, Result},
    lifecycle::{DRAINING, FAILED, Lifecycle, READY},
    storage::{Operation, Worker},
    validation,
};
use serde_json::json;
use std::{
    future::IntoFuture,
    pin::Pin,
    sync::{
        Arc,
        atomic::{AtomicU64, Ordering},
    },
    task::{Context, Poll},
    time::Instant,
};
use tokio::{
    net::TcpListener,
    sync::oneshot,
    time::{Duration, sleep, timeout},
};

struct App {
    life: Arc<Lifecycle>,
    global: Arc<Budget>,
    writes: Arc<Budget>,
    reads: Arc<Budget>,
    writer: Arc<Worker>,
    reader: Arc<Worker>,
    limits: Limits,
    next: AtomicU64,
}
struct GuardBody {
    inner: Body,
    _permit: Permit,
}
impl HttpBody for GuardBody {
    type Data = Bytes;
    type Error = axum::Error;
    fn poll_frame(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
    ) -> Poll<Option<std::result::Result<Frame<Bytes>, Self::Error>>> {
        Pin::new(&mut self.inner).poll_frame(cx)
    }
    fn is_end_stream(&self) -> bool {
        self.inner.is_end_stream()
    }
    fn size_hint(&self) -> SizeHint {
        self.inner.size_hint()
    }
}
fn logged_error(code: &'static str, id: &str, method: &str) -> Response<Body> {
    let response = errors::error(code);
    eprintln!(
        "{}",
        json!({"event":"request_error","requestId":id,"method":method,"status":response.status().as_u16(),"code":code})
    );
    response
}
fn log_complete(app: &App, id: &str, method: &str, response: &Response<Body>, start: Instant) {
    eprintln!(
        "{}",
        json!({"event":"request_complete","requestId":id,"method":method,"status":response.status().as_u16(),"durationMs":start.elapsed().as_secs_f64()*1000.0,"writes":app.writes.count(),"writeBytes":app.writes.bytes(),"reads":app.reads.count()})
    );
}
async fn handler(State(app): State<Arc<App>>, request: Request<Body>) -> Response<Body> {
    let start = Instant::now();
    let id = app.next.fetch_add(1, Ordering::Relaxed).to_string();
    let method = request.method().to_string();
    let permit = match app.global.acquire(0) {
        Some(p) => p,
        None => {
            let response = logged_error("overloaded", &id, &method);
            log_complete(&app, &id, &method, &response, start);
            return response;
        }
    };
    let response = match handle(app.clone(), request, &id).await {
        Ok(response) => response,
        Err(code) => logged_error(code, &id, &method),
    };
    log_complete(&app, &id, &method, &response, start);
    let (parts, body) = response.into_parts();
    Response::from_parts(
        parts,
        Body::new(GuardBody {
            inner: body,
            _permit: permit,
        }),
    )
}
async fn handle(app: Arc<App>, request: Request<Body>, id: &str) -> Result<Response<Body>> {
    if app.life.get() != READY {
        return Err("service_unavailable");
    }
    let path = request.uri().path();
    let method = request.method().as_str();
    if !matches!(path, "/health" | "/v1/logs") {
        return Err("not_found");
    }
    let allowed = if path == "/health" {
        "GET"
    } else {
        "GET, POST"
    };
    if method != "GET" && (path == "/health" || method != "POST") {
        let mut response = logged_error("method_not_allowed", id, method);
        response
            .headers_mut()
            .insert(header::ALLOW, allowed.parse().unwrap());
        if method == "HEAD" {
            *response.body_mut() = Body::empty();
        }
        return Ok(response);
    }
    #[cfg(feature = "fault-injection")]
    if path == "/v1/logs" {
        rustbucket::faults::barrier("before_parse", id).await;
    }
    if method == "POST" {
        let media = request
            .headers()
            .get(header::CONTENT_TYPE)
            .and_then(|h| h.to_str().ok())
            .unwrap_or("")
            .to_ascii_lowercase();
        let parts = media.split(';').map(str::trim).collect::<Vec<_>>();
        if request.headers().contains_key(header::CONTENT_ENCODING)
            || parts.first() != Some(&"application/json")
            || parts.len() > 2
            || (parts.len() == 2 && parts[1] != "charset=utf-8")
        {
            return Err("unsupported_media_type");
        }
    }
    if (path == "/health" || method == "POST")
        && request.uri().query().is_some_and(|q| !q.is_empty())
    {
        return Err("bad_request");
    }
    if path == "/health" {
        return Ok(errors::json_response(200, json!({"status":"ok"})));
    }
    if method == "POST" {
        let body = timeout(
            Duration::from_secs(15),
            to_bytes(request.into_body(), app.limits.body),
        )
        .await
        .map_err(|_| "bad_request")?
        .map_err(|_| "payload_too_large")?;
        let events = validation::batch(&body)?;
        #[cfg(feature = "fault-injection")]
        rustbucket::faults::barrier("before_admission", id).await;
        if app.life.get() != READY {
            return Err("service_unavailable");
        }
        let permit = app.writes.acquire(body.len()).ok_or("overloaded")?;
        let id = id.to_owned();
        // The capped task owns the permit and work even if the HTTP future disconnects.
        let outcome = tokio::spawn(async move {
            #[cfg(feature = "fault-injection")]
            {
                rustbucket::faults::barrier("after_admission", &id).await;
                for name in ["writer_failure", "reader_failure"] {
                    rustbucket::faults::barrier(name, &id).await;
                    if rustbucket::faults::selected(name) {
                        if name == "writer_failure" {
                            app.writer.crash();
                        } else {
                            app.reader.crash();
                        }
                        app.life.fail();
                    }
                }
            }
            if !matches!(app.life.get(), READY | DRAINING) {
                return Err("service_unavailable");
            }
            app.writer
                .request(Operation::Write(events), permit, id)?
                .await
                .map_err(|_| "service_unavailable")?
        })
        .await
        .map_err(|_| "service_unavailable")??;
        Ok(errors::json_response(201, outcome))
    } else {
        let query = validation::query(request.uri().query().unwrap_or(""))?;
        if app.life.get() != READY {
            return Err("service_unavailable");
        }
        let permit = app.reads.acquire(0).ok_or("overloaded")?;
        let id = id.to_owned();
        let outcome = tokio::spawn(async move {
            #[cfg(feature = "fault-injection")]
            rustbucket::faults::barrier("after_read_admission", &id).await;
            app.reader
                .request(Operation::Read(query), permit, id)?
                .await
                .map_err(|_| "service_unavailable")?
        })
        .await
        .map_err(|_| "service_unavailable")??;
        Ok(errors::json_response(200, outcome))
    }
}
async fn join_worker(worker: &Worker) {
    let join = worker.join.lock().expect("worker join lock").take();
    if let Some(join) = join {
        let _ = tokio::task::spawn_blocking(move || join.join()).await;
    }
}
async fn wait_shutdown(life: Arc<Lifecycle>) {
    loop {
        if matches!(life.get(), DRAINING | FAILED) {
            break;
        }
        life.changed.notified().await;
    }
}
async fn run() -> std::result::Result<i32, Box<dyn std::error::Error>> {
    errors::initialize()?;
    let config = Config::load()?;
    let life = Lifecycle::new();
    #[cfg(feature = "fault-injection")]
    rustbucket::faults::initialize();
    let writer = Arc::new(
        Worker::start(
            &config.db,
            &config.schema,
            false,
            config.limits.writes,
            life.clone(),
        )
        .await?,
    );
    let reader = match Worker::start(
        &config.db,
        &config.schema,
        true,
        config.limits.reads,
        life.clone(),
    )
    .await
    {
        Ok(w) => Arc::new(w),
        Err(e) => {
            writer.stop();
            join_worker(&writer).await;
            return Err(e.into());
        }
    };
    let listener = match TcpListener::bind((config.host.as_str(), config.port)).await {
        Ok(l) => l,
        Err(e) => {
            writer.stop();
            reader.stop();
            join_worker(&writer).await;
            join_worker(&reader).await;
            return Err(e.into());
        }
    };
    let port = listener.local_addr()?.port();
    let app = Arc::new(App {
        life: life.clone(),
        global: Budget::new(config.limits.global, usize::MAX),
        writes: Budget::new(config.limits.writes, config.limits.write_bytes),
        reads: Budget::new(config.limits.reads, usize::MAX),
        writer: writer.clone(),
        reader: reader.clone(),
        limits: config.limits.clone(),
        next: AtomicU64::new(1),
    });
    let router = Router::new().fallback(handler).with_state(app.clone());
    #[cfg(unix)]
    {
        use tokio::signal::unix::{SignalKind, signal};
        let mut term = signal(SignalKind::terminate())?;
        let mut interrupt = signal(SignalKind::interrupt())?;
        let state = life.clone();
        tokio::spawn(async move {
            loop {
                tokio::select! {_=term.recv()=>{},_=interrupt.recv()=>{}}
                state.drain();
            }
        });
    }
    let (stop_tx, stop_rx) = oneshot::channel::<()>();
    let serve = axum::serve(listener, router)
        .with_graceful_shutdown(async {
            let _ = stop_rx.await;
        })
        .into_future();
    tokio::pin!(serve);
    life.ready();
    println!("{}", json!({"event":"ready","port":port}));
    let server_ended = tokio::select! {result=&mut serve=>{if result.is_err()||life.get()==READY{life.fail();}true},_=wait_shutdown(life.clone())=>false};
    #[cfg(feature = "fault-injection")]
    println!("{}", json!({"event":"draining"}));
    let _ = stop_tx.send(());
    let drain = async {
        let network = async {
            if !server_ended {
                let _ = serve.await;
            }
        };
        let storage = async {
            while app.writes.count() > 0 || app.reads.count() > 0 {
                sleep(Duration::from_millis(5)).await;
            }
            writer.stop();
            reader.stop();
            join_worker(&writer).await;
            join_worker(&reader).await;
        };
        tokio::join!(network, storage);
    };
    if timeout(Duration::from_millis(config.limits.shutdown_ms), drain)
        .await
        .is_err()
    {
        eprintln!(
            "{}",
            json!({"event":"shutdown_deadline","outstandingWrites":app.writes.count(),"outstandingReads":app.reads.count(),"ambiguous":true})
        );
        std::process::exit(1);
    }
    let fatal = life.get() == FAILED;
    life.stop();
    eprintln!("{}", json!({"event":"stopped","fatal":fatal}));
    Ok(i32::from(fatal))
}
#[tokio::main(flavor = "current_thread")]
async fn main() {
    let code = match run().await {
        Ok(code) => code,
        Err(_) => {
            eprintln!("{}", json!({"event":"startup_failed"}));
            1
        }
    };
    std::process::exit(code);
}
