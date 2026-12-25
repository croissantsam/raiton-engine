# 12. Memory Management

Memory consumption is a first-class architectural constraint.

- Prefer compact structures.
- Reuse allocations when practical.
- Avoid unnecessary clones.
- Use bounded caches.
- Define eviction policies.
- Apply backpressure.
- Release page-specific resources when a page is closed.

Measure DOM, CSS, layout, JavaScript heap, images, fonts, network buffers, cache and GPU memory.

Track RSS, heap usage, allocation counts, allocated bytes and peak memory.

# 13. Threading Architecture

Use a small, bounded number of threads.

- Main execution thread: DOM, JavaScript, events and coordination.
- IO: networking and asynchronous resource loading.
- Bounded worker pool: independent style and layout tasks.
- GPU: graphics and compositing.

Never create a thread per page, resource or operation.

Measure synchronization and scheduling costs.

# 14. Performance

Use Speedometer 3, JetStream, MotionMark, WebXPRT and fixed real-world web pages.

Measure parsing, DOM construction, style, layout, paint, rasterization, JavaScript, navigation latency, frame time, CPU, RSS and allocations.

Benchmark before and after significant changes.

Investigate regressions greater than 2%.

Never claim an optimization without measurements.

# 15. Networking

The HTTP/1.1 client uses `std::net` and `rustls` for TLS. Use `hyper` where it
fits.

Implement HTTP/1.1, HTTP/2, cookies, cache, connection pooling, streaming, cancellation and resource prioritization.

Avoid unnecessary buffering and copying.

