"use strict";
// Keys are never part of the settings object. Only a provider name and model ID
// may persist in this tab. The backend holds the secret until cleared or stopped.
const engines = (() => {
  let state,
    provider = "ollama",
    model = "",
    started = false;
  const label = (kind = provider, id = model) =>
    kind === "openai"
      ? "OpenAI · " + (state?.openai?.models?.[id] || id)
      : kind === "llama"
        ? "Qwen4 · 35B"
        : kind === "ollama"
          ? "Qwen3.5 · 4B"
          : "规则复核";
  function describe(m) {
    return m.method === "rule" ? "规则复核" : label(m.method || "ollama", m.model || "");
  }
  function activate(p, id, remember = true) {
    provider = p;
    model = id;
    if (remember) sessionStorage.setItem("sprintEngine", JSON.stringify({ provider, model }));
    const cloud = provider === "openai";
    const ready = cloud
      ? state.openai.configured
      : provider === "llama"
        ? state.llama.available
        : state.coach.available;
    $("health").classList.toggle("off", !(ready && state.pose));
    $("health").querySelector("span").textContent = cloud ? "OpenAI · 云端" : "本机 · 教练设置";
    $("health").title = "教练设置 · " + label();
    $("enginePick").innerHTML =
      icon("sliders-horizontal") + `<span>${esc(label())}</span>` + icon("chevron-down");
    $("enginePick").classList.toggle("is-cloud", cloud);
    $("enginePick").title = "切换模型或配置密钥";
    $("question").placeholder = cloud ? "提问将发送到 OpenAI…" : "向本机教练提问…";
    $("question").setAttribute("aria-label", $("question").placeholder);
    $("runCoach").title = cloud ? "发送至 OpenAI 生成报告" : "用本机模型生成报告";
    $("enginePreview").title = provider === "llama" ? "预览 Qwen4 的检索证据" : "预览 OpenAI 的检索证据";
    $("modeHint").textContent = cloud ? "本机动捕 · OpenAI 教练" : "本机处理与保存";
    if ($("cpCoach")) $("cpCoach").title = "复核两段动作 · " + label();
  }
  async function sync() {
    state = await api("/api/status");
    if (!started) {
      let pref = {};
      try {
        pref = JSON.parse(sessionStorage.getItem("sprintEngine") || "{}") || {};
      } catch {}
      const known = ["ollama", "llama", "openai"].includes(pref.provider);
      const p =
        known && (pref.provider !== "openai" || state.openai.configured)
          ? pref.provider
          : state.llama.available
            ? "llama"
            : "ollama";
      activate(p, Object.hasOwn(state.openai.models, pref.model) ? pref.model : state.openai.default, false);
      started = true;
    } else activate(provider, model, false);
  }
  async function storeKey() {
    const input = $("sessionKey");
    if (!input.value.trim()) return;
    const request = fetch("/api/coach/key", {
      method: "POST",
      headers: { "X-Sprint": "1", "Content-Type": "text/plain" },
      body: input.value.trim(),
      redirect: "error",
    });
    input.value = "";
    let response;
    try {
      response = await request;
    } catch {
      throw Error("无法连接本机服务。");
    }
    const data = await response.json();
    if (!response.ok) throw Error(data.detail || "保存密钥失败。");
    state.openai = data;
  }
  async function settings(preselect) {
    if (asking) {
      toast("本次分析正在进行中，请稍后再切换模型。");
      return;
    }
    modal("教练设置", '<p id="engineWait">正在检查本机服务…</p>');
    const wait = $("engineWait");
    try {
      await sync();
    } catch {
      return showError(Error("无法读取教练配置，请检查 SprintAI 服务。"));
    }
    if (!dialog.open || !$("engineWait") || wait !== $("engineWait")) return;
    let choice = preselect || provider;
    const cards = [
      [
        "llama",
        "Qwen4 · 35B",
        "llama.cpp · 18087",
        state.llama.available
          ? state.llama.busy
            ? "分析中"
            : "可用"
          : state.llama.state === "loading"
            ? "加载中"
            : "未启动",
      ],
      ["openai", "OpenAI", "Responses API", state.openai.configured ? "已配置" : "待配置"],
      ["ollama", "Qwen3.5 · 4B", "Ollama · 11434", state.coach.available ? "可用" : "未启动"],
    ];
    modal(
      "教练设置",
      `<div id="providerSettings">
    <div class="engine-list">${cards.map(([key, title, info, status]) => `<button data-provider="${key}" type="button"><span class="engine-radio"></span><span><strong>${title}</strong><small>${info}</small></span><em>${status}</em></button>`).join("")}</div>
    <div id="localOptions"></div>
    <div id="cloudOptions">
     <label>OpenAI 模型<select id="modelChoice">${Object.entries(state.openai.models)
       .map(
         ([id, name]) => `<option value="${esc(id)}" ${id === model ? "selected" : ""}>${esc(name)}</option>`,
       )
       .join("")}</select></label>
     <label>API Key<input type="password" id="sessionKey" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="510" placeholder="${state.openai.configured ? "已配置，留空保留当前密钥" : "sk-…  仅输入到本机服务"}"></label>
     <div class="key-tools"><button id="keyCheck">测试连接</button><button id="forgetKey" ${state.openai.configured ? "" : "hidden"}>清除密钥</button></div>
     <p id="keyNote" role="status">测试使用固定短文本，会产生少量 API 用量。保存设置不会发起模型请求。</p>
     <div class="cloud-note">密钥只在本机服务内存中，重启服务即清除。选用 OpenAI 后，提问和生成报告会将问题、阶段、必要的测量摘要与检索片段发送至 OpenAI。请勿填写身份信息。勾选看图后会额外发送局部原片及同帧骨架图，画面可能包含人脸。完整视频、文件名和历史问答留在本机。API 另行计费。</div>
    </div>
    <div class="engine-bottom"><button id="refresh" class="btn">${icon("refresh-cw")} 重新检查</button><button id="setEngine" class="btn primary">应用设置</button></div>
    </div>`,
    );
    dialog.scrollTop = 0;
    const current = $("providerSettings");
    function choose(key) {
      choice = key;
      all("[data-provider]").forEach((b) =>
        b.setAttribute("aria-pressed", String(b.dataset.provider === choice)),
      );
      const cloud = choice === "openai";
      $("cloudOptions").hidden = !cloud;
      $("localOptions").hidden = cloud;
      if (!cloud) $("sessionKey").value = "";
      const info = choice === "llama" ? state.llama : state.coach;
      $("localOptions").textContent =
        choice === "llama"
          ? info.available
            ? "本机生成动作解读、技术纠错与练习。35B 在 CPU 上运行，完整报告可能需要几分钟。"
            : "未检测到对应的模型，请先双击「启动 Qwen4 本机服务.command」，加载后重新检查。"
          : info.available
            ? "本机轻量模式。Qwen3.5 根据测量与资料选择预设复核步骤、提示语与练习。"
            : "请先启动 Ollama，检查 qwen3.5:4b 模型。";
      $("setEngine").disabled = !cloud && !info.available;
      $("setEngine").textContent = cloud ? "保存并启用 OpenAI" : "使用本机模型";
    }
    choose(choice);
    const task = async (fn) => {
      const alive = () => dialog.open && $("providerSettings") === current;
      all("#providerSettings button,#providerSettings input,#providerSettings select").forEach(
        (n) => (n.disabled = true),
      );
      $("formError").textContent = "";
      try {
        await fn(alive);
      } catch (e) {
        if (alive()) {
          showError(e);
          $("keyNote").textContent = state.openai.configured
            ? "已在内存中保存密钥。请检查密钥、权限及所选模型。"
            : "请输入密钥后重试。";
        }
      } finally {
        if (alive()) {
          all("#providerSettings button,#providerSettings input,#providerSettings select").forEach(
            (n) => (n.disabled = false),
          );
          choose(choice);
          $("forgetKey").hidden = !state.openai.configured;
        }
      }
    };
    all("[data-provider]").forEach((b) => (b.onclick = () => choose(b.dataset.provider)));
    $("refresh").onclick = () => settings(choice);
    $("keyCheck").onclick = () =>
      task(async (alive) => {
        const id = $("modelChoice").value;
        $("keyNote").textContent = "正在用固定短文本测试模型，不发送训练记录…";
        await storeKey();
        if (!state.openai.configured) throw Error("请先输入密钥。");
        await api("/api/coach/check", "POST", { model: id });
        if (alive()) {
          $("keyNote").textContent = "连接成功 · " + state.openai.models[id] + "。点「保存并启用」切换。";
          $("sessionKey").placeholder = "已配置，留空保留当前密钥";
          document.querySelector('[data-provider="openai"] em').textContent = "已连接";
        }
      });
    $("forgetKey").onclick = () =>
      task(async (alive) => {
        state.openai = await api("/api/coach/key", "DELETE");
        if (provider === "openai") activate(state.llama.available ? "llama" : "ollama", model);
        if (alive()) {
          await settings("openai");
          toast("密钥已从本机服务清除。");
        }
      });
    $("setEngine").onclick = () =>
      task(async (alive) => {
        const id = $("modelChoice").value;
        if (choice === "openai") {
          await storeKey();
          if (!state.openai.configured) throw Error("请先输入 OpenAI API Key。");
        }
        if (!alive()) return;
        activate(choice, id);
        dialog.close();
        chat();
        toast("已选用 " + label() + (choice === "openai" ? "，提问会产生 API 用量。" : "。"));
      });
  }
  async function preview() {
    if (!d) return;
    const target = provider === "llama" ? "llama" : "openai";
    const question = $("question").value.trim() || guidance.general;
    const local = guidance.localAnswer(question, d);
    if (local) return modal("本机直接回答", `<p>${esc(local)}</p><p>无需检索或调用模型。</p>`);
    if (provider === "ollama")
      return modal(
        "本机快速复核",
        "<p>4B 模型使用本机预设的复核方法。选择 GPT 或 Qwen4 后可以预览分段测量与资料。</p>",
      );
    modal("检索预览", '<p id="evidenceWait">正在本机检索…</p>');
    const node = $("evidenceWait");
    try {
      const prepared = await guidance.prepare(d, {
        provider: target,
        question,
        frame,
        revision: d.revision,
      });
      if (!dialog.open || node !== $("evidenceWait")) return;
      const result = prepared.preview;
      if (prepared.local || result?.local) {
        node.textContent = prepared.local || result.local;
        return;
      }
      const data = result.data;
      modal(
        "检索预览 · " + label(target, model),
        `<div class="evidence-panel">
       <p>仅本机预览，未调用大模型。下面是该问题将使用的测量和资料。${target === "openai" ? "每条书刊附入选的原文段落。" : "本机 35B 使用中文笔记。"} </p>
       <h3>${esc(guidance.name(data.问题))}</h3><div class="preview-detail">${esc(data.阶段)} · ${esc(data.回答方式)} · ${result.sources.length} 条来源</div>
       ${data.问题.includes(coachBrief.mark) ? `<details class="raw-answer"><summary>短答要求与关键帧输入</summary>${esc(data.问题.split(coachBrief.mark)[1])}</details>` : ""}
       ${["看动作", "步频与时长", "分段均速"]
         .filter((k) => data[k])
         .map((k) => `<p><b>${k}</b>　${esc(data[k])}</p>`)
         .join("")}
       ${
         data.关节曲线
           ? `<details class="raw-answer"><summary>模型读取的关节曲线</summary>${Object.values(data.关节曲线)
               .map((t) => `<p>${esc(t)}</p>`)
               .join("")}</details>`
           : ""
       }
       <div class="pre-measure">${Object.values(data.测量)
         .map((t) => `<p>${esc(t)}</p>`)
         .join("")}</div>
       ${result.sources.map((n, i) => reference(typeof data.资料["S" + (i + 1)] === "string" ? { ...n, text: data.资料["S" + (i + 1)] } : n, i) + (data.资料["S" + (i + 1)]?.原文 ? `<details class="raw-passage"><summary>将发送的英文段落</summary><p>${esc(data.资料["S" + (i + 1)].原文)}</p></details>` : "")).join("")}</div>`,
      );
      dialog.scrollTop = 0;
    } catch (e) {
      if (dialog.open && node === $("evidenceWait")) node.textContent = e.message;
    }
  }
  function payload() {
    return { provider, model: model || undefined };
  }
  function pending() {
    return (
      "正在核对动作并检索本地书刊，调用 " +
      label() +
      "…" +
      (provider === "llama" ? " 本机 35B 可能需要几分钟，请勿重复提交。" : "")
    );
  }
  dialog.addEventListener("close", () => {
    if ($("sessionKey")) $("sessionKey").value = "";
  });
  $("enginePick").onclick = () => settings();
  $("enginePreview").onclick = preview;
  $("runCoach").onclick = () =>
    firstReview.applicable()
      ? firstReview.create()
      : ask($("question").value.trim() || (provider === "ollama" ? "" : guidance.general));
  return { sync, settings, payload, describe, pending, preview, label, status: () => state };
})();
