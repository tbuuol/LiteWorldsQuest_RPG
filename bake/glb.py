"""Reading and rewriting the JSON part of a .glb (the binary part is left as it is)."""
import json, struct


def read(path):
    data = open(path, "rb").read()
    magic, version, length = struct.unpack_from("<4sII", data, 0)
    assert magic == b"glTF" and version == 2, path
    jl, jt = struct.unpack_from("<I4s", data, 12)
    doc = json.loads(data[20:20 + jl])
    return doc, data[20 + jl:]


def write(path, doc, rest):
    j = json.dumps(doc, separators=(",", ":")).encode()
    j += b" " * (-len(j) % 4)
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(j) + len(rest)))
        f.write(struct.pack("<I4s", len(j), b"JSON")); f.write(j); f.write(rest)


def triangles(doc):
    """Triangles per material name."""
    out = {}
    for mesh in doc.get("meshes", []):
        for prim in mesh["primitives"]:
            name = doc["materials"][prim["material"]]["name"] if "material" in prim else "?"
            n = doc["accessors"][prim["indices"]]["count"] // 3 if "indices" in prim else doc["accessors"][prim["attributes"]["POSITION"]]["count"] // 3
            out[name] = out.get(name, 0) + n
    return out
