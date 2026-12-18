#!/bin/zsh
cd -- "${0:A:h}" || exit 1
SPRINTAI_PORT=8766 exec /bin/zsh "./启动 SprintAI.command" "$@"
