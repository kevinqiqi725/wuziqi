from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse
import json
import os
import re
import time


ROOMS = {}
ROOM_TTL_SECONDS = 60 * 60 * 3
ROOM_PATTERN = re.compile(r"^/api/rooms/(\d{4})(?:/(answer))?$")


class GomokuHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        match = ROOM_PATTERN.match(parsed.path)
        if match:
            self.handle_get_room(match.group(1))
            return

        if parsed.path.startswith("/api/"):
            self.send_json({"error": "接口不存在"}, 404)
            return

        super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        match = ROOM_PATTERN.match(parsed.path)
        if not match:
            self.send_json({"error": "接口不存在"}, 404)
            return

        room_code = match.group(1)
        action = match.group(2)
        payload = self.read_json()

        if action == "answer":
            self.handle_post_answer(room_code, payload)
        else:
            self.handle_post_room(room_code, payload)

    def handle_get_room(self, room_code):
        cleanup_rooms()
        room = ROOMS.get(room_code)
        if not room:
            self.send_json({"error": "房间不存在或已过期"}, 404)
            return

        room["updated_at"] = time.time()
        self.send_json(
            {
                "room": room_code,
                "offer": room.get("offer"),
                "answer": room.get("answer"),
            }
        )

    def handle_post_room(self, room_code, payload):
        offer = payload.get("offer")
        if not offer:
            self.send_json({"error": "缺少房间信息"}, 400)
            return

        cleanup_rooms()
        ROOMS[room_code] = {
            "offer": offer,
            "answer": None,
            "created_at": time.time(),
            "updated_at": time.time(),
        }
        self.send_json({"ok": True, "room": room_code})

    def handle_post_answer(self, room_code, payload):
        answer = payload.get("answer")
        room = ROOMS.get(room_code)
        if not room:
            self.send_json({"error": "房间不存在或已过期"}, 404)
            return

        if not answer:
            self.send_json({"error": "缺少加入信息"}, 400)
            return

        room["answer"] = answer
        room["updated_at"] = time.time()
        self.send_json({"ok": True, "room": room_code})

    def read_json(self):
        length = int(self.headers.get("Content-Length", "0"))
        if length <= 0:
            return {}

        raw = self.rfile.read(length).decode("utf-8")
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return {}

    def send_json(self, payload, status=200):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


def cleanup_rooms():
    now = time.time()
    expired = [
        code
        for code, room in ROOMS.items()
        if now - room.get("updated_at", room.get("created_at", now)) > ROOM_TTL_SECONDS
    ]
    for code in expired:
        ROOMS.pop(code, None)


def main():
    port = int(os.environ.get("PORT", "4173"))
    server = ThreadingHTTPServer(("0.0.0.0", port), GomokuHandler)
    print("糯米五子棋局域网服务器已启动")
    print(f"监听地址：http://0.0.0.0:{port}")
    print("按 Ctrl+C 停止服务器")
    server.serve_forever()


if __name__ == "__main__":
    main()
