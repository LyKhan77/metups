from importlib.metadata import PackageNotFoundError, version

try:
    __version__ = version("metups")
except PackageNotFoundError:  # dijalankan dari sumber tanpa dipasang (skrip pemasangan scripts/setup-asr.py hanya butuh pustaka standar)
    __version__ = "0+source"
