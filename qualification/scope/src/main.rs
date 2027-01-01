use oxc_allocator::Allocator;
use oxc_parser::Source;
use oxc_semantic::SemanticBuilder;
use oxc_span::GetSpan;

fn main() {
    let path = std::env::args_os().nth(1).expect("input file");
    let allocator = Allocator::default();
    let parsed = Source::read_from_file(std::path::Path::new(&path), &allocator)
        .unwrap()
        .parse();
    assert!(parsed.diagnostics.is_empty(), "parse error");
    let built = SemanticBuilder::new_compiler()
        .with_build_nodes(true)
        .build(&parsed.program);
    assert!(built.diagnostics.is_empty(), "semantic error");
    let semantics = built.semantic;
    let scopes = semantics.scoping();
    for symbol in scopes.symbol_ids() {
        for r in semantics.symbol_references(symbol) {
            let span = semantics.nodes().get_node(r.node_id()).kind().span();
            println!("{} local {}", span.start, scopes.symbol_name(symbol));
        }
    }
    for (name, references) in scopes.root_unresolved_references() {
        for id in references {
            let r = scopes.get_reference(*id);
            let span = semantics.nodes().get_node(r.node_id()).kind().span();
            println!("{} global {}", span.start, name);
        }
    }
}
