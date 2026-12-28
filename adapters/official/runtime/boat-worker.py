#!/usr/bin/env python3
"""Pinned, non-listening WorkCell worker for disposable Boat sandboxes."""
import base64
import hashlib
import json
import os
import pathlib
import re
import signal
import stat
import subprocess
import sys
import tarfile
import tempfile
import time

VERSION = "workcell-boat-worker/0.1.0"
RUN_RE = re.compile(r"^wc-[0-9a-f]{32}$")
ATTEMPT_RE = re.compile(r"^[A-Za-z0-9._-]{1,128}$")
ACTIVE_CONTAINER = None

def fail(message):
    print(message, file=sys.stderr)
    raise SystemExit(70)

def load_request(filename, schema):
    path = pathlib.Path(filename)
    if not path.is_absolute() or path.is_symlink() or path.stat().st_size > 1_048_576:
        fail("unsafe worker request")
    try:
        value = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        fail("malformed worker request")
    if not isinstance(value, dict) or value.get("schema") != schema:
        fail("unsupported worker request schema")
    return value

def atomic_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    encoded = (json.dumps(value, sort_keys=True, separators=(",", ":")) + "\n").encode()
    fd, temporary = tempfile.mkstemp(prefix=path.name + ".", dir=path.parent)
    try:
        os.fchmod(fd, 0o600)
        os.write(fd, encoded)
        os.fsync(fd)
    finally:
        os.close(fd)
    os.replace(temporary, path)

def docker(*args, check=True, timeout=30):
    return subprocess.run(["docker", *args], capture_output=True, check=check, timeout=timeout)

def prepare(filename):
    request = load_request(filename, "workcell-boat-worker-prepare/v1alpha1")
    if set(request) != {"schema", "run_id", "archive", "sha256", "max_files", "max_bytes", "max_depth"} or not RUN_RE.fullmatch(str(request.get("run_id", ""))):
        fail("invalid prepare request")
    archive = pathlib.Path(request["archive"])
    root = pathlib.Path("/home/user/workcell-runs") / request["run_id"] / "workspace"
    if not archive.is_file() or archive.is_symlink() or hashlib.sha256(archive.read_bytes()).hexdigest() != request["sha256"]:
        fail("workspace archive digest mismatch")
    total = 0
    with tarfile.open(archive, "r") as bundle:
        members = bundle.getmembers()
        if len(members) > request["max_files"]:
            fail("workspace archive has too many files")
        seen = set()
        for member in members:
            parts = pathlib.PurePosixPath(member.name).parts
            stripped = parts[1:] if len(parts) > 1 else ()
            normalized = "/".join(stripped)
            if not stripped or any(part in {"", ".", ".."} for part in stripped) or len(stripped) > request["max_depth"] or normalized in seen:
                fail("unsafe workspace archive path")
            seen.add(normalized)
            if not (member.isfile() or member.isdir()):
                fail("unsafe workspace archive entry type")
            total += member.size
            if total > request["max_bytes"]:
                fail("workspace archive expands beyond limit")
        root.mkdir(parents=True, exist_ok=True, mode=0o700)
        for member in members:
            parts = pathlib.PurePosixPath(member.name).parts[1:]
            target = root.joinpath(*parts)
            if member.isdir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                source = bundle.extractfile(member)
                if source is None:
                    fail("workspace archive entry is unreadable")
                with target.open("wb") as output:
                    while True:
                        chunk = source.read(1024 * 1024)
                        if not chunk:
                            break
                        output.write(chunk)
                os.chmod(target, member.mode & 0o777)

def bounded_logs(container, maximum, secrets):
    out = docker("logs", container, check=False, timeout=30)
    stdout, stderr = out.stdout, out.stderr
    for secret in secrets:
        raw = secret.encode()
        if raw:
            stdout = stdout.replace(raw, b"[REDACTED]")
            stderr = stderr.replace(raw, b"[REDACTED]")
            if len(raw) >= 8:
                encoded = base64.b64encode(raw)
                stdout = stdout.replace(encoded, b"[REDACTED]")
                stderr = stderr.replace(encoded, b"[REDACTED]")
    combined = stdout[:maximum]
    stderr_budget = max(0, maximum - len(combined))
    return combined.decode("utf-8", "replace"), stderr[:stderr_budget].decode("utf-8", "replace"), len(stdout) + len(stderr) > maximum

def validate_execute(request):
    allowed = {"schema", "run_id", "nonce", "attempt_id", "image", "argv", "workdir", "environment", "secret_names", "controls"}
    if set(request) != allowed or not RUN_RE.fullmatch(str(request.get("run_id", ""))) or not ATTEMPT_RE.fullmatch(str(request.get("attempt_id", ""))):
        fail("invalid worker identity")
    if not isinstance(request["argv"], list) or not request["argv"] or len(request["argv"]) > 1024 or not all(isinstance(x, str) and "\0" not in x for x in request["argv"]):
        fail("invalid worker argv")
    if request["workdir"] != "/workspace" or not isinstance(request["environment"], dict):
        fail("invalid worker execution settings")
    controls = request["controls"]
    if set(controls) != {"cpus", "memory", "pids", "timeout_ms", "max_output_bytes", "network", "read_only_root", "tmpfs"}:
        fail("invalid worker controls")
    if controls["network"] != "none" or controls["read_only_root"] is not True or controls["tmpfs"] != ["/tmp"]:
        fail("unsupported worker security profile")
    if not isinstance(controls["cpus"], (int, float)) or controls["cpus"] <= 0 or not re.fullmatch(r"[1-9][0-9]*(?:[mMgG])", str(controls["memory"])) or not isinstance(controls["pids"], int) or not 1 <= controls["pids"] <= 4096:
        fail("invalid worker resource controls")
    if not isinstance(controls["timeout_ms"], int) or not 1 <= controls["timeout_ms"] <= 600_000 or not isinstance(controls["max_output_bytes"], int) or not 1 <= controls["max_output_bytes"] <= 8_388_608:
        fail("invalid worker bounds")

def execute(filename):
    global ACTIVE_CONTAINER
    request = load_request(filename, "workcell-boat-worker/v1alpha1")
    validate_execute(request)
    root = pathlib.Path("/home/user/workcell-runs") / request["run_id"]
    evidence = root / "evidence" / (request["attempt_id"] + ".json")
    if evidence.exists():
        existing = json.loads(evidence.read_text())
        if existing.get("request_sha256") != hashlib.sha256(pathlib.Path(filename).read_bytes()).hexdigest():
            fail("attempt id collision")
        return
    workspace = root / "workspace"
    image = request["image"]["reference"]
    digest = request["image"].get("digest", "")
    if digest:
        image = f"{image}@{digest}"
    if docker("image", "inspect", image, check=False).returncode != 0:
        docker("pull", image, timeout=300)
    inspected = json.loads(docker("image", "inspect", image, "--format", "{{json .RepoDigests}}").stdout.decode() or "[]")
    if digest and not any(item.endswith("@" + digest) for item in inspected):
        fail("workload image digest mismatch")
    name = "wc-" + request["run_id"][3:15] + "-" + hashlib.sha256(request["attempt_id"].encode()).hexdigest()[:12]
    labels = ["--label", f"workcell.run_id={request['run_id']}", "--label", f"workcell.nonce={request['nonce']}", "--label", f"workcell.attempt_id={request['attempt_id']}", "--label", f"workcell.worker={VERSION}"]
    env_args = []
    secrets = []
    for key, value in sorted(request["environment"].items()):
        if not re.fullmatch(r"[A-Z_][A-Z0-9_]*", key) or not isinstance(value, str) or "\0" in value:
            fail("invalid worker environment")
        env_args.extend(["--env", f"{key}={value}"])
        if key in request["secret_names"]:
            secrets.append(value)
    controls = request["controls"]
    if os.getuid() == 0:
        fail("worker must run as the non-root sandbox user")
    create = ["create", "--name", name, "--workdir", "/workspace", "--user", f"{os.getuid()}:{os.getgid()}", "--read-only", "--tmpfs", "/tmp:rw,noexec,nosuid,nodev,size=64m", "--network", "none", "--ipc", "private", "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--cpus", str(controls["cpus"]), "--memory", str(controls["memory"]), "--pids-limit", str(controls["pids"]), "--mount", f"type=bind,src={workspace},dst=/workspace,rw", *labels, *env_args, image, *request["argv"]]
    container_id = docker(*create).stdout.decode().strip()
    ACTIVE_CONTAINER = container_id
    started = time.monotonic()
    timed_out = False
    try:
        docker("start", container_id)
        try:
            waited = docker("wait", container_id, timeout=controls["timeout_ms"] / 1000 + 5)
            exit_code = int(waited.stdout.decode().strip())
        except subprocess.TimeoutExpired:
            timed_out = True
            docker("kill", container_id, check=False)
            docker("wait", container_id, check=False)
            exit_code = None
        stdout, stderr, truncated = bounded_logs(container_id, controls["max_output_bytes"], secrets)
        status = subprocess.run(["git", "-C", str(workspace), "status", "--porcelain=v1", "-z", "--untracked-files=all"], capture_output=True, timeout=30)
        terminal = {"status": "timed-out" if timed_out else "exited", "exit_code": exit_code, "signal": "SIGKILL" if timed_out else None, "reason": "worker-timeout" if timed_out else "container-exit", "timed_out": timed_out, "cancelled": False, "certainty": "terminal"}
        record = {"schema": "workcell-boat-worker-result/v1alpha1", "request_sha256": hashlib.sha256(pathlib.Path(filename).read_bytes()).hexdigest(), "worker_version": VERSION, "container_id": container_id, "terminal": terminal, "stdout": stdout, "stderr": stderr, "logs": {"complete": not truncated, "truncated": truncated, "ordering": "per-stream"}, "workspace_status_base64": base64.b64encode(status.stdout).decode(), "workspace_delta_complete": status.returncode == 0, "observations": {"duration_ms": int((time.monotonic() - started) * 1000), "image": image}}
        atomic_json(evidence, record)
    finally:
        docker("rm", "-f", container_id, check=False)
        ACTIVE_CONTAINER = None

def export(filename):
    request = load_request(filename, "workcell-boat-worker-export/v1alpha1")
    if set(request) != {"schema", "run_id", "declarations", "max_bytes"} or not RUN_RE.fullmatch(str(request.get("run_id", ""))) or not isinstance(request.get("declarations"), list):
        fail("invalid export request")
    root = pathlib.Path("/home/user/workcell-runs") / request["run_id"]
    workspace = root / "workspace"
    names = []
    workspace_real = workspace.resolve()
    for name in request["declarations"]:
        if not isinstance(name, str) or not name or name.startswith("/") or ".." in pathlib.PurePosixPath(name).parts or "\0" in name:
            fail("unsafe artifact declaration")
        target = workspace / name
        try:
            target.relative_to(workspace)
            resolved = target.resolve(strict=True)
            resolved.relative_to(workspace_real)
        except (FileNotFoundError, ValueError):
            fail("unsafe or missing artifact path")
        current = workspace
        for part in pathlib.PurePosixPath(name).parts:
            current = current / part
            if current.is_symlink():
                fail("unsafe artifact link")
        mode = target.lstat().st_mode
        if not (stat.S_ISREG(mode) or stat.S_ISDIR(mode)):
            fail("unsafe artifact type")
        if target.is_dir():
            for directory, dirnames, filenames in os.walk(target, followlinks=False):
                for child in [*(pathlib.Path(directory) / item for item in dirnames), *(pathlib.Path(directory) / item for item in filenames)]:
                    child_mode = child.lstat().st_mode
                    if child.is_symlink() or not (stat.S_ISREG(child_mode) or stat.S_ISDIR(child_mode)):
                        fail("unsafe nested artifact entry")
        names.append(name)
    destination = root / "artifacts" / "export.tar"
    destination.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
    with tarfile.open(destination, "w", dereference=False) as archive:
        for name in names:
            archive.add(workspace / name, arcname=name, recursive=True)
    os.chmod(destination, 0o600)
    if destination.stat().st_size > request["max_bytes"]:
        destination.unlink()
        fail("artifact archive too large")

def main():
    if len(sys.argv) != 3 or sys.argv[1] not in {"prepare", "execute", "export"}:
        fail("usage: boat-worker.py {prepare|execute|export} REQUEST")
    if sys.argv[1] == "prepare": prepare(sys.argv[2])
    elif sys.argv[1] == "execute": execute(sys.argv[2])
    else: export(sys.argv[2])

def terminate(_signum, _frame):
    if ACTIVE_CONTAINER:
        docker("rm", "-f", ACTIVE_CONTAINER, check=False)
    raise SystemExit(143)

if __name__ == "__main__":
    signal.signal(signal.SIGTERM, terminate)
    signal.signal(signal.SIGINT, terminate)
    main()
