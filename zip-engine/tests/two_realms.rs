//! Two script realms open at the same time on one thread.

use zip_base::ViewportSize;
use zip_engine::Page;

#[test]
fn two_realms_stay_open_on_one_thread() {
    let viewport = ViewportSize::new(800, 600);
    let mut first = Page::from_html("<title>First</title><p id=\"one\">one</p>", viewport);
    let mut second = Page::from_html("<title>Second</title><p id=\"two\">two</p>", viewport);

    let mut first_realm = first.open_script_realm().expect("the first realm opens");
    let mut second_realm = second
        .open_script_realm()
        .expect("the second realm opens while the first is open");

    first_realm
        .eval(
            "globalThis.marker = 'first'; \
             document.getElementById('one').textContent = 'changed';",
        )
        .expect("the first realm runs a script");

    let second_outcome = second_realm
        .eval(
            "globalThis.marker = 'second'; \
             document.title + '|' + String(document.getElementById('one')) + '|' + \
             document.getElementById('two').textContent",
        )
        .expect("the second realm runs a script");
    assert_eq!(
        second_outcome.completion.as_deref(),
        Some("Second|null|two")
    );

    let first_outcome = first_realm
        .eval(
            "document.title + '|' + globalThis.marker + '|' + \
             document.getElementById('one').textContent",
        )
        .expect("the first realm runs a script again");
    assert_eq!(
        first_outcome.completion.as_deref(),
        Some("First|first|changed")
    );

    drop(second_realm);
    let after_second = first_realm
        .eval("globalThis.marker + ':' + document.title")
        .expect("the first realm runs after the second closes");
    assert_eq!(after_second.completion.as_deref(), Some("first:First"));

    drop(first_realm);
    assert_eq!(first.title(), Some("First"));
    assert_eq!(second.title(), Some("Second"));
}
