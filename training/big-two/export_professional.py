"""Convert XavionM/Big_Two's pinned four-player checkpoint into server-only data."""
import argparse
import hashlib
from pathlib import Path

import torch
from torch import nn

SOURCE_SHA = "d71648d6f3679d89e54efb48affd39dd831c71b050eff8ed1b3ead4f79b4cb43"


def export(source, target):
    if hashlib.sha256(source.read_bytes()).hexdigest() != SOURCE_SHA:
        raise ValueError("Unexpected checkpoint")
    data = torch.load(source, map_location="cpu", weights_only=True)
    if data["arch"] != "mlp" or data["input_dim"] != 288 or data["meta"]["players"] != 4:
        raise ValueError("Unexpected architecture")
    layers = []
    for inputs, outputs in [(288, 512), (512, 512), (512, 256)]:
        layers.extend([nn.Linear(inputs, outputs), nn.LayerNorm(outputs), nn.ReLU()])
    model = nn.Module()
    model.net = nn.Sequential(*layers, nn.Linear(256, 1))
    params = data["state_dict"]
    model.load_state_dict(params, strict=True)
    raw = bytearray()
    for name in model.state_dict():
        tensor = params[name]
        if tensor.dtype != torch.float32 or not tensor.isfinite().all():
            raise ValueError(f"Invalid tensor {name}")
        raw.extend(tensor.numpy().astype("<f4").tobytes())
    target.write_bytes(raw)
    print(hashlib.sha256(raw).hexdigest())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("target", type=Path)
    args = parser.parse_args()
    export(args.source, args.target)
