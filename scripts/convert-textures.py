"""将 assets-src/textures 下的云层与水体重叠贴图转换为 WebP，输出到 public/textures。

PNG 源图仅作转换输入，放在 assets-src/textures 以免随站点部署；
仅在需要重新生成贴图时运行：python scripts/convert-textures.py
CI 不依赖 Python，转换后的 WebP 文件随源码提交。
"""

from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SOURCE_DIR = ROOT / "assets-src" / "textures"
TEXTURES = ROOT / "public" / "textures"

JOBS = [
    ("earth_clouds_4k.png", "earth_clouds_4k.webp", 82),
    ("earth_water_4k.png", "earth_water_4k.webp", 82),
]


def main():
    for source, target, quality in JOBS:
        src = SOURCE_DIR / source
        dst = TEXTURES / target
        if not src.exists():
            print(f"跳过 {source}：源文件不存在")
            continue
        with Image.open(src) as image:
            image.save(dst, "WEBP", quality=quality, method=6)
        before = src.stat().st_size / 1024 / 1024
        after = dst.stat().st_size / 1024 / 1024
        print(f"{source} -> {target}: {before:.2f} MB -> {after:.2f} MB")


if __name__ == "__main__":
    main()
