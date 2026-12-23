#!/bin/zsh -l
set -eu
cd "${0:A:h}"
python3 background.py
open -t .local/Вход.txt
open http://127.0.0.1:18740/projects
