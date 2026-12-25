fn main() {
    println!("cargo:rerun-if-env-changed=BLOOD_LIB_DIR");
    if std::env::var("CARGO_FEATURE_BLOOD").is_ok() {
        let dir = std::env::var("BLOOD_LIB_DIR").expect("BLOOD_LIB_DIR must point at libblood_html.a");
        println!("cargo:rustc-link-search=native={dir}");
        println!("cargo:rustc-link-lib=static=blood_html");
    }
}
