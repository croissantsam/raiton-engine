use super::*;

fn own_property<'s>(
    scope: &mut PinScope<'s, '_>,
    object: Local<'s, Object>,
    name: &str,
) -> Option<Local<'s, Value>> {
    let key = V8String::new(scope, name)?;
    let value = object.get(scope, key.into())?;
    (!value.is_undefined()).then_some(value)
}

fn host_kind<'s>(scope: &mut PinScope<'s, '_>, object: Local<'s, Object>) -> Option<u32> {
    if own_property(scope, object, "__zipImageData").is_some_and(|value| value.is_true()) {
        return Some(3);
    }
    if own_property(scope, object, "__zipBody").is_some() {
        return Some(0);
    }
    let bytes = own_property(scope, object, "__zipSharedBytes")?;
    if !bytes.is_typed_array() {
        return None;
    }
    let file = own_property(scope, object, "__name").is_some_and(|value| value.is_string());
    Some(if file { 2 } else { 1 })
}

struct MessageSerializer;

impl ValueSerializerImpl for MessageSerializer {
    fn throw_data_clone_error<'s>(
        &self,
        scope: &mut PinScope<'s, '_>,
        message: Local<'s, V8String>,
    ) {
        let text = message.to_rust_string_lossy(scope);
        let text = if text.is_empty() {
            "The object could not be cloned.".to_owned()
        } else {
            text
        };
        let text = if text.contains("DataCloneError") {
            text
        } else {
            format!("DataCloneError: {text}")
        };
        if let Some(error) = string(scope, &text) {
            let exception = v8::Exception::error(scope, error);
            scope.throw_exception(exception);
        }
    }

    fn has_custom_host_object(&self, _isolate: &v8::Isolate) -> bool {
        true
    }

    fn is_host_object<'s>(
        &self,
        scope: &mut PinScope<'s, '_>,
        object: Local<'s, Object>,
    ) -> Option<bool> {
        Some(host_kind(scope, object).is_some())
    }

    fn get_shared_array_buffer_id<'s>(
        &self,
        scope: &mut PinScope<'s, '_>,
        shared_array_buffer: Local<'s, v8::SharedArrayBuffer>,
    ) -> Option<u32> {
        // A SharedArrayBuffer is cloneable only in a cross-origin isolated
        // realm. Otherwise the message fails with DataCloneError.
        let global = scope.get_current_context().global(scope);
        let isolated = string(scope, "crossOriginIsolated")
            .and_then(|key| global.get(scope, key.into()))
            .is_some_and(|value| value.is_true());
        if !isolated {
            return None;
        }
        Some(super::super::thread::store_shared_buffer(
            scope,
            shared_array_buffer,
        ))
    }

    fn write_host_object<'s>(
        &self,
        scope: &mut PinScope<'s, '_>,
        object: Local<'s, Object>,
        serializer: &dyn ValueSerializerHelper,
    ) -> Option<bool> {
        let Some(kind) = host_kind(scope, object) else {
            return Some(false);
        };
        if kind == 0 {
            if let Some(text) = string(scope, "DataCloneError: The object could not be cloned.") {
                let error = v8::Exception::error(scope, text);
                scope.throw_exception(error);
            }
            return None;
        }
        let context = scope.get_current_context();
        serializer.write_uint32(kind);
        if kind == 3 {
            for name in ["width", "height", "data", "colorSpace", "pixelFormat"] {
                let Some(value) = own_property(scope, object, name) else {
                    return Some(false);
                };
                if serializer.write_value(context, value) != Some(true) {
                    return Some(false);
                }
            }
            return Some(true);
        }
        let bytes = own_property(scope, object, "__zipSharedBytes")?;
        let empty = V8String::new(scope, "")?.into();
        let blob_type = own_property(scope, object, "__type").unwrap_or(empty);
        if serializer.write_value(context, bytes) != Some(true) {
            return Some(false);
        }
        if serializer.write_value(context, blob_type) != Some(true) {
            return Some(false);
        }
        if kind == 2 {
            let name = own_property(scope, object, "__name")?;
            let modified = own_property(scope, object, "__lastModified")
                .unwrap_or_else(|| v8::Number::new(scope, 0.0).into());
            if serializer.write_value(context, name) != Some(true) {
                return Some(false);
            }
            if serializer.write_value(context, modified) != Some(true) {
                return Some(false);
            }
        }
        Some(true)
    }
}

struct MessageDeserializer;

impl ValueDeserializerImpl for MessageDeserializer {
    fn read_host_object<'s>(
        &self,
        scope: &mut PinScope<'s, '_>,
        deserializer: &dyn ValueDeserializerHelper,
    ) -> Option<Local<'s, Object>> {
        let mut kind = 0u32;
        if !deserializer.read_uint32(&mut kind) {
            return None;
        }
        let context = scope.get_current_context();
        if kind == 3 {
            let width = deserializer.read_value(context)?;
            let height = deserializer.read_value(context)?;
            let data = deserializer.read_value(context)?;
            let color_space = deserializer.read_value(context)?;
            let pixel_format = deserializer.read_value(context)?;
            let object = Object::new(scope);
            if let Some(host) = crate::js_modules::host(scope)
                && let Some(key) = V8String::new(scope, "__zipImageDataPrototype")
                && let Some(prototype) = host.get(scope, key.into())
                && !prototype.is_undefined()
            {
                let _ = object.set_prototype(scope, prototype);
            }
            for (name, value) in [
                ("__zipImageData", v8::Boolean::new(scope, true).into()),
                ("width", width),
                ("height", height),
                ("data", data),
                ("colorSpace", color_space),
                ("pixelFormat", pixel_format),
            ] {
                let key = V8String::new(scope, name)?;
                object.create_data_property(scope, key.into(), value)?;
            }
            return Some(object);
        }
        let bytes = deserializer.read_value(context)?;
        let blob_type = deserializer.read_value(context)?;
        let mut file_name: Option<Local<'s, Value>> = None;
        let mut file_modified: Option<Local<'s, Value>> = None;
        if kind == 2 {
            file_name = Some(deserializer.read_value(context)?);
            file_modified = Some(deserializer.read_value(context)?);
        }
        let host = crate::js_modules::host(scope)?;
        let prototype_key = V8String::new(
            scope,
            if kind == 2 {
                "__zipFilePrototype"
            } else {
                "__zipBlobPrototype"
            },
        )?;
        let prototype = host.get(scope, prototype_key.into())?;
        let object = Object::new(scope);
        object.set_prototype(scope, prototype)?;
        let bytes_key = V8String::new(scope, "__zipSharedBytes")?;
        let type_key = V8String::new(scope, "__type")?;
        object.create_data_property(scope, bytes_key.into(), bytes)?;
        object.create_data_property(scope, type_key.into(), blob_type)?;
        if kind == 2 {
            let name_key = V8String::new(scope, "__name")?;
            let modified_key = V8String::new(scope, "__lastModified")?;
            object.create_data_property(scope, name_key.into(), file_name?)?;
            let modified = file_modified.unwrap_or_else(|| v8::Number::new(scope, 0.0).into());
            object.create_data_property(scope, modified_key.into(), modified)?;
        }
        Some(object)
    }

    fn get_shared_array_buffer_from_id<'s>(
        &self,
        scope: &mut PinScope<'s, '_>,
        transfer_id: u32,
    ) -> Option<Local<'s, v8::SharedArrayBuffer>> {
        super::super::thread::shared_buffer(scope, transfer_id)
    }
}

/// The result of serializing one message value.
pub(crate) enum Encoded {
    /// The bytes of the message.
    Ok(Vec<u8>),
    /// The value cannot be cloned.
    CloneError,
    /// A script error, such as a throwing getter, is pending again.
    #[allow(dead_code)]
    Thrown,
}

/// Serializes one message value for a worker channel.
pub(crate) fn serialize_message(scope: &mut PinScope<'_, '_>, value: Local<'_, Value>) -> Encoded {
    let try_catch = std::pin::pin!(v8::TryCatch::new(scope));
    let mut try_catch = try_catch.init();
    let bytes = {
        let scope: &mut PinScope<'_, '_> = &mut try_catch;
        let serializer = ValueSerializer::new(scope, Box::new(MessageSerializer));
        serializer.write_header();
        let context = scope.get_current_context();
        let ok = serializer.write_value(context, value);
        match ok {
            Some(true) => Some(serializer.release()),
            _ => None,
        }
    };
    if try_catch.has_caught() {
        try_catch.rethrow();
        return Encoded::Thrown;
    }
    match bytes {
        Some(data) => Encoded::Ok(data),
        None => Encoded::CloneError,
    }
}

/// Deserializes one message value in the current realm.
pub(crate) fn deserialize_message<'s>(
    scope: &mut PinScope<'s, '_>,
    bytes: &[u8],
) -> Option<Local<'s, Value>> {
    let deserializer = ValueDeserializer::new(scope, Box::new(MessageDeserializer), bytes);
    deserializer.set_supports_legacy_wire_format(true);
    let context = scope.get_current_context();
    if deserializer.read_header(context) != Some(true) {
        return None;
    }
    deserializer.read_value(context)
}
