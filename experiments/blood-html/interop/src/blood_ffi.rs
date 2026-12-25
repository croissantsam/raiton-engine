// C ABI boundary to the Blood HTML parser static library.
//
// With the `blood` feature (default) the library is linked and called. Without
// it the binary has no reference to the library, so the linker pulls nothing
// from it; the size difference measures what linking Blood adds.

#[cfg(feature = "blood")]
mod enabled {
    use std::os::raw::c_char;

    unsafe extern "C" {
        fn blood_thread_enter() -> i32;
        fn blood_thread_leave();
        fn blood_last_trap_code() -> i32;
        fn blood_last_trap_msg() -> *const c_char;
        fn blood_html_parse(
            input_ptr: *const u8,
            input_len: usize,
            out_ptr: *mut u8,
            out_len: usize,
        ) -> i64;
        fn blood_html_trap_probe(input_ptr: *const u8, input_len: usize) -> i64;
    }

    pub fn enter() -> i32 {
        unsafe { blood_thread_enter() }
    }

    pub fn leave() {
        unsafe { blood_thread_leave() };
    }

    pub fn trap_code() -> i32 {
        unsafe { blood_last_trap_code() }
    }

    pub fn trap_message() -> String {
        let ptr = unsafe { blood_last_trap_msg() };
        if ptr.is_null() {
            return String::new();
        }
        unsafe { std::ffi::CStr::from_ptr(ptr) }
            .to_string_lossy()
            .into_owned()
    }

    pub fn parse(input_ptr: *const u8, input_len: usize, out_ptr: *mut u8, out_len: usize) -> i64 {
        unsafe { blood_html_parse(input_ptr, input_len, out_ptr, out_len) }
    }

    pub fn trap_probe(input_ptr: *const u8, input_len: usize) -> i64 {
        unsafe { blood_html_trap_probe(input_ptr, input_len) }
    }
}

#[cfg(not(feature = "blood"))]
mod enabled {
    pub fn enter() -> i32 {
        0
    }
    pub fn leave() {}
    pub fn trap_code() -> i32 {
        -99
    }
    pub fn trap_message() -> String {
        String::new()
    }
    pub fn parse(_input_ptr: *const u8, _input_len: usize, _out_ptr: *mut u8, _out_len: usize) -> i64 {
        -1
    }
    pub fn trap_probe(_input_ptr: *const u8, _input_len: usize) -> i64 {
        -1
    }
}

pub use enabled::*;
