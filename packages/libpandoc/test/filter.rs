//! A pandoc JSON filter for the tests of wasm filters: `DO` says what it does.
use std::io::Read;

#[link(wasm_import_module = "libpandoc")]
unsafe extern "C" {
    fn convert(options: *const u8, options_len: usize, input: *const u8, input_len: usize, has_input: i32) -> i32;
    fn read_many(request: *const u8, request_len: usize) -> i32;
    fn query(query: *const u8, query_len: usize) -> i32;
    safe fn result_len(part: i32) -> usize;
    fn result_read(part: i32, to: *mut u8);
}

/// The last call's result: "ok: OUTPUT", or "KIND: MESSAGE".
fn result(status: i32) -> String {
    let part = |i| {
        let mut v = vec![0u8; result_len(i)];
        unsafe { result_read(i, v.as_mut_ptr()) };
        String::from_utf8(v).unwrap()
    };
    if status == 0 { format!("ok: {}", part(0)) } else { format!("{}: {}", part(2), part(3)) }
}

/// A document of one code block.
fn block(text: &str) {
    println!(r#"{{"pandoc-api-version":[1,24],"meta":{{}},"blocks":[{{"t":"CodeBlock","c":[["",[],[]],{text:?}]}}]}}"#);
}

fn main() {
    let var = |name| std::env::var(name).unwrap_or_default();
    let mut doc = String::new();
    std::io::stdin().read_to_string(&mut doc).unwrap();
    let asked = var("ASK");
    let (p, n) = (asked.as_ptr(), asked.len());
    match var("DO").as_str() {
        "upper" => print!("{}", doc.replace("\"hi\"", "\"HI\"")),
        "tell" => {
            let mut told: Vec<String> = std::env::vars().map(|(k, v)| format!("{k}={v}")).collect();
            told.sort();
            told.insert(0, std::env::args().collect::<Vec<_>>().join(" "));
            block(&told.join("\n"));
        }
        "junk" => print!("{{"),
        "convert" => block(&result(unsafe { convert(p, n, "~~hi~~".as_ptr(), 6, 1) })),
        "read_many" => block(&result(unsafe { read_many(p, n) })),
        "query" => block(&result(unsafe { query(p, n) })),
        _ => std::process::exit(3),
    }
}
