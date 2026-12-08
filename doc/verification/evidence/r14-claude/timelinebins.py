import json
import sys


def changes(hashes):
    return sum(before != after for before, after in zip(hashes, hashes[1:]))


with open(sys.argv[1]) as raw:
    probe = json.load(raw)

seconds = int(sys.argv[2])
start_ms = probe["t0perf"]
pose_messages = [
    message for message in probe["ws"]
    if message["topic"] == "/world/pendulum/dynamic_pose/info"
]
rows = []
for index in range(seconds * 2):
    start = start_ms + index * 500
    end = start + 500
    canvas_hashes = [
        sample["h"] for sample in probe["samples"] if start <= sample["w"] < end
    ]
    pose_hashes = [
        message["h"] for message in pose_messages if start <= message["t"] < end
    ]
    rows.append({
        "t_s": index / 2,
        "raf_per_s": len(canvas_hashes) * 2,
        "canvas_distinct_per_s": changes(canvas_hashes) * 2,
        "ws_pose_msgs_per_s": len(pose_hashes) * 2,
        "ws_pose_payload_changes_per_s": changes(pose_hashes) * 2,
    })

print(json.dumps({
    "bin_s": 0.5,
    "note": "canvas hashed at half resolution per rAF; ws payload hash excludes the protobuf header (timestamp) field",
    "rows": rows,
}, indent=1))
