#!/bin/zsh
cd -- "${0:A:h}" || exit 1
pidfile="../../work/sprintai-8766.pid"
if [[ -f "$pidfile" ]]; then
    server=$(cat "$pidfile")
    if [[ "$server" == <-> ]] && curl -fsS --noproxy '*' -m 2 'http://127.0.0.1:8766/api/ping' 2>/dev/null | grep -Fq "\"service\":\"SprintAI\",\"pid\":$server}"; then
        kill -TERM "$server"
        echo '已请求停止 8766 上的 SprintAI。本机 Ollama 不受影响。'
        exit 0
    fi
fi
echo '未检测到本目录启动的 SprintAI 服务。'
