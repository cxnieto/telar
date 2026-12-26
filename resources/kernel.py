import ast, base64, builtins, io, json, sys, traceback, contextlib

real = sys.stdout
scope = {"__name__": "__main__"}
hidden = set(scope)


def send(**m):
    real.write(json.dumps(m, default=str) + "\n")
    real.flush()


class Stream(io.TextIOBase):
    def __init__(self, name):
        self.name_ = name

    def writable(self):
        return True

    def write(self, s):
        if s:
            send(type="stream", name=self.name_, text=s)
        return len(s)


def bundle(v):
    data = {"text/plain": repr(v)}
    for attr, mime in (("_repr_html_", "text/html"), ("_repr_markdown_", "text/markdown"), ("_repr_svg_", "image/svg+xml"), ("_repr_png_", "image/png")):
        if isinstance(v, type) or not hasattr(v, attr):
            continue
        try:
            r = getattr(v, attr)()
        except Exception:
            continue
        if r:
            data[mime] = base64.b64encode(r).decode() if isinstance(r, bytes) else r
    return data


def figures():
    plt = sys.modules.get("matplotlib.pyplot")
    if not plt:
        return
    for n in plt.get_fignums():
        b = io.BytesIO()
        plt.figure(n).savefig(b, format="png", bbox_inches="tight", dpi=110)
        send(type="display", data={"image/png": base64.b64encode(b.getvalue()).decode()})
    plt.close("all")


def variables():
    out = []
    for k, v in list(scope.items()):
        if k.startswith("_") or k in hidden or type(v).__name__ in ("module", "function", "type", "builtin_function_or_method"):
            continue
        shape = getattr(v, "shape", None)
        try:
            size = str(shape) if shape is not None else str(len(v)) if hasattr(v, "__len__") else ""
            text = repr(v)
        except Exception as e:
            size, text = "", f"<{e}>"
        out.append({"name": k, "type": type(v).__name__, "size": size, "value": text[:160]})
    return out


def display(*values):
    for v in values:
        send(type="display", data=bundle(v))


def no_input(prompt=""):
    raise RuntimeError("input() is not available in a notebook. Run the code as a .py file in the terminal.")


builtins.input = no_input
scope["display"] = display
hidden.add("display")


def run(code):
    lines = []
    for l in code.split("\n"):
        if l.startswith("!") or l.startswith("%"):
            cmd = l[1:].strip()
            if l.startswith("%") and not cmd.startswith("pip "):
                lines.append("pass")
                continue
            if cmd.startswith("pip "):
                cmd = f'"{sys.executable}" -m {cmd}'
            lines.append(f"import subprocess as _s; print(_s.run({cmd!r}, shell=True, capture_output=True, text=True).stdout)")
        else:
            lines.append(l)
    tree = ast.parse("\n".join(lines), "<cell>")
    last = tree.body.pop() if tree.body and isinstance(tree.body[-1], ast.Expr) else None
    exec(compile(tree, "<cell>", "exec"), scope)
    if last is not None:
        v = eval(compile(ast.Expression(last.value), "<cell>", "eval"), scope)
        if v is not None:
            scope["_"] = v
            send(type="result", data=bundle(v))
    figures()


try:
    import matplotlib

    matplotlib.use("Agg")
except ImportError:
    pass

sys.path.insert(0, "")
send(type="ready", version=sys.version.split()[0])
for line in sys.stdin:
    m = json.loads(line)
    ok = True
    with contextlib.redirect_stdout(Stream("stdout")), contextlib.redirect_stderr(Stream("stderr")):
        try:
            run(m["code"])
        except BaseException as e:
            ok = False
            tb = traceback.format_exception(type(e), e, e.__traceback__)
            send(type="error", ename=type(e).__name__, evalue=str(e), traceback=[t for t in tb if "kernel.py" not in t])
    send(type="done", ok=ok, vars=variables())
