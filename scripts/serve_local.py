"""Start the optional local web server only when the user runs this script."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import webbrowser

def main():
    directory = Path(__file__).resolve().parents[1] / "app"
    handler = partial(SimpleHTTPRequestHandler, directory=str(directory))
    with ThreadingHTTPServer(("127.0.0.1", 8766), handler) as server:
        url = f"http://127.0.0.1:{server.server_port}/"
        print("Go Beginner Trainer:", url, flush=True)
        print("Stop with Ctrl+C. Local storage is tied to this server address.", flush=True)
        webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass

if __name__ == "__main__":
    main()