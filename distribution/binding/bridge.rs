// Generated projects use a private wire representation. The public API is index.mjs.
use neon::prelude::*;
use neon::result::NeonResult;

pub trait Wire: Sized {
    fn read<'a>(cx: &mut FunctionContext<'a>, value: Handle<'a, JsValue>) -> NeonResult<Self>;
    fn write<'a>(self, cx: &mut FunctionContext<'a>, budget: &mut Budget) -> JsResult<'a, JsValue>;
}

// Limit output conversion even if a component expands a small input.
pub struct Budget {
    nodes: usize,
    bytes: usize,
}
impl Budget {
    pub fn new() -> Self {
        Self {
            nodes: 65536,
            bytes: 1048576,
        }
    }
    pub fn charge(
        &mut self,
        cx: &mut FunctionContext,
        nodes: usize,
        bytes: usize,
    ) -> NeonResult<()> {
        if nodes > self.nodes || bytes > self.bytes {
            return cx.throw_range_error("binding output limit");
        }
        self.nodes -= nodes;
        self.bytes -= bytes;
        Ok(())
    }
}

impl Wire for String {
    fn read<'a>(cx: &mut FunctionContext<'a>, v: Handle<'a, JsValue>) -> NeonResult<Self> {
        Ok(v.downcast_or_throw::<JsString, _>(cx)?.value(cx))
    }
    fn write<'a>(self, cx: &mut FunctionContext<'a>, budget: &mut Budget) -> JsResult<'a, JsValue> {
        budget.charge(cx, 0, self.len())?;
        Ok(cx.string(self).upcast())
    }
}
impl Wire for bool {
    fn read<'a>(cx: &mut FunctionContext<'a>, v: Handle<'a, JsValue>) -> NeonResult<Self> {
        Ok(v.downcast_or_throw::<JsBoolean, _>(cx)?.value(cx))
    }
    fn write<'a>(self, cx: &mut FunctionContext<'a>, _: &mut Budget) -> JsResult<'a, JsValue> {
        Ok(cx.boolean(self).upcast())
    }
}
impl Wire for f64 {
    fn read<'a>(cx: &mut FunctionContext<'a>, v: Handle<'a, JsValue>) -> NeonResult<Self> {
        let n = v.downcast_or_throw::<JsNumber, _>(cx)?.value(cx);
        if !n.is_finite() {
            return cx.throw_range_error("non-finite input");
        }
        Ok(n)
    }
    fn write<'a>(self, cx: &mut FunctionContext<'a>, _: &mut Budget) -> JsResult<'a, JsValue> {
        if !self.is_finite() {
            return cx.throw_range_error("non-finite output");
        }
        Ok(cx.number(self).upcast())
    }
}
impl<T: Wire> Wire for Vec<T> {
    fn read<'a>(cx: &mut FunctionContext<'a>, v: Handle<'a, JsValue>) -> NeonResult<Self> {
        let a = v.downcast_or_throw::<JsArray, _>(cx)?;
        if a.len(cx) > 65536 {
            return cx.throw_range_error("binding input limit");
        }
        (0..a.len(cx))
            .map(|i| {
                let value = a.get(cx, i)?;
                T::read(cx, value)
            })
            .collect()
    }
    fn write<'a>(self, cx: &mut FunctionContext<'a>, budget: &mut Budget) -> JsResult<'a, JsValue> {
        budget.charge(cx, self.len(), 0)?;
        let a = JsArray::new(cx, self.len());
        for (i, item) in self.into_iter().enumerate() {
            let value = item.write(cx, budget)?;
            a.set(cx, i as u32, value)?;
        }
        Ok(a.upcast())
    }
}
impl<T: Wire> Wire for Option<T> {
    fn read<'a>(cx: &mut FunctionContext<'a>, v: Handle<'a, JsValue>) -> NeonResult<Self> {
        if v.is_a::<JsNull, _>(cx) {
            Ok(None)
        } else {
            T::read(cx, v).map(Some)
        }
    }
    fn write<'a>(self, cx: &mut FunctionContext<'a>, budget: &mut Budget) -> JsResult<'a, JsValue> {
        match self {
            Some(v) => v.write(cx, budget),
            None => Ok(cx.null().upcast()),
        }
    }
}
#[derive(Debug, Clone, PartialEq)]
pub enum Optional<T> {
    Missing,
    Present(T),
}
impl<T: Wire> Wire for Optional<T> {
    fn read<'a>(cx: &mut FunctionContext<'a>, v: Handle<'a, JsValue>) -> NeonResult<Self> {
        if v.is_a::<JsUndefined, _>(cx) {
            Ok(Self::Missing)
        } else {
            T::read(cx, v).map(Self::Present)
        }
    }
    fn write<'a>(self, cx: &mut FunctionContext<'a>, budget: &mut Budget) -> JsResult<'a, JsValue> {
        match self {
            Self::Present(v) => v.write(cx, budget),
            Self::Missing => Ok(cx.undefined().upcast()),
        }
    }
}

macro_rules! record {
    ($name:ident { $($field:ident : $ty:ty => $key:literal,)+ }) => {
        #[derive(Debug,Clone,PartialEq)]
        pub struct $name { $(pub $field: $ty,)+ }
        impl $crate::bridge::Wire for $name {
            fn read<'a>(cx: &mut neon::prelude::FunctionContext<'a>, v: neon::prelude::Handle<'a, neon::prelude::JsValue>) -> neon::result::NeonResult<Self> {
                use neon::prelude::*;
                let obj=v.downcast_or_throw::<JsObject,_>(cx)?;
                Ok(Self { $($field: {
                    let value=obj.get(cx,$key)?;
                    <$ty as $crate::bridge::Wire>::read(cx,value)?
                },)+ })
            }
            fn write<'a>(self, cx: &mut neon::prelude::FunctionContext<'a>, budget:&mut $crate::bridge::Budget) -> neon::prelude::JsResult<'a, neon::prelude::JsValue> {
                use neon::prelude::*;
                let obj=cx.empty_object();
                $(
                  let value=self.$field.write(cx,budget)?;
                  if !value.is_a::<JsUndefined,_>(cx) {
                      budget.charge(cx,1,0)?;
                      obj.set(cx,$key,value)?;
                  }
                )+
                Ok(obj.upcast())
            }
        }
    };
}
pub(crate) use record;
