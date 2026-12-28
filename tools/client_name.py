"""What name the Python jobs give outside sites: read from tools/client_name.mjs, the one place it is decided."""
import pathlib
import re

_SRC = pathlib.Path(__file__).with_name("client_name.mjs").read_text(encoding="utf-8")
CLIENT = re.search(r'^export const CLIENT = "([^"]+)";', _SRC, re.M).group(1)
