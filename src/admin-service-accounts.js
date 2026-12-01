(function () {
  var state = {
    loaded: false,
    loading: false,
    saving: false,
    error: "",
    message: "",
    rows: [],
    storage: "",
    /** Accordion: "" = all collapsed; only one section open at a time */
    openPanel: "",
    attendanceMonth: "",
    attendanceHistory: [],
    attendanceLoading: false,
    attendanceError: "",
    attendanceLoaded: false,
    wageMonth: "",
    wageRows: [],
    wageLoading: false,
    wageError: "",
    wageLoaded: false,
  };

  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function isDbUuid(v) {
    if (window.MCJAdminPrivacy && window.MCJAdminPrivacy.isDbUuid) return window.MCJAdminPrivacy.isDbUuid(v);
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || "").trim());
  }
  function isDevLogin(v) {
    if (window.MCJAdminPrivacy && window.MCJAdminPrivacy.isDevLogin) return window.MCJAdminPrivacy.isDevLogin(v);
    var s = String(v || "").trim().toLowerCase();
    if (!s) return false;
    if (/\.meow\.test$/i.test(s)) return true;
    if (/^(service|boss|companion|admin)\./i.test(s)) return true;
    return isDbUuid(s);
  }
  function publicEmailLabel(email) {
    if (window.MCJAdminPrivacy && window.MCJAdminPrivacy.publicEmailLabel) return window.MCJAdminPrivacy.publicEmailLabel(email);
    var s = String(email || "").trim();
    if (!s || isDevLogin(s)) return "未绑定邮箱";
    return s;
  }
  function dedupeServiceRows(rows) {
    var seen = Object.create(null);
    var out = [];
    (rows || []).forEach(function (row) {
      if (!row) return;
      var key = String(row.id || row.uid || row.email || row.loginEmail || "");
      if (!key) { out.push(row); return; }
      if (seen[key]) return;
      seen[key] = 1;
      out.push(row);
    });
    return out;
  }
  function formatCsCode(row) {
    var direct = String((row && (row.csCode || row.cs_code || row.staffCode || row.staff_code)) || "").trim();
    if (/^CS\d+$/i.test(direct)) return direct.toUpperCase();
    var name = String((row && row.name) || "").trim();
    var m = name.match(/(\d{3,8})$/);
    if (m) return "CS" + String(m[1]).padStart(6, "0");
    return "未分配";
  }
  function onlineStatusLabel(row) {
    var direct = String((row && row.onlineStatus) || "").trim();
    if (/^(在线|离线|接待中)$/.test(direct)) return direct;
    var clock = String((row && row.todayClockStatus) || "");
    var receptions = Number((row && row.todayReceptions) || 0) || 0;
    if (/上班|工作中|在岗/i.test(clock)) return receptions > 0 ? "接待中" : "在线";
    if (/接待/i.test(clock)) return "接待中";
    return "离线";
  }
  function workHoursLabel(row) {
    var h = row && row.todayWorkHours;
    if (h == null || h === "" || h === "-") return "-";
    var n = Number(h);
    if (Number.isFinite(n)) return n + " 小时";
    return String(h);
  }
  function adminDevInfoHtml(rows) {
    if (window.MCJAdminPrivacy && window.MCJAdminPrivacy.adminDevInfoHtml) return window.MCJAdminPrivacy.adminDevInfoHtml(rows);
    var items = (rows || []).filter(function (r) {
      return r && r[1] != null && String(r[1]).trim() !== "" && String(r[1]).trim() !== "-";
    });
    if (!items.length) return "";
    return (
      '<details class="admin-dev-info"><summary>账号内部标识</summary><div class="admin-dev-info-body">' +
      items
        .map(function (r) {
          return "<div><span>" + esc(r[0]) + "</span><code>" + esc(r[1]) + "</code></div>";
        })
        .join("") +
      "</div></details>"
    );
  }
  function statusChip(text) {
    var t = String(text || "");
    var cls = /启用|在线|接待中|通过|完成/.test(t) ? "ok" : /停用|离线|拒绝|冻结/.test(t) ? "bad" : "wait";
    return '<span class="chip ' + cls + '">' + esc(t || "-") + "</span>";
  }
  function toast(message, isError) {
    var msg = String(message || "");
    if (!msg) return;
    try {
      if (window.MCJNotify && typeof window.MCJNotify.push === "function") {
        window.MCJNotify.push(isError ? "error" : "system", isError ? "失败" : "成功", msg, "客服管理");
        return;
      }
    } catch (e) {}
    try {
      alert(msg);
    } catch (e2) {}
  }
  function adminRole() {
    try {
      var raw = localStorage.getItem("adminUser") || sessionStorage.getItem("adminUser") || "{}";
      var user = JSON.parse(raw);
      return user.adminRole || user.role || localStorage.getItem("mcjRole") || sessionStorage.getItem("mcjRole") || "admin";
    } catch (e) {
      return localStorage.getItem("mcjRole") || sessionStorage.getItem("mcjRole") || "admin";
    }
  }
  function adminToken() {
    return window.MCJAdminAuthFetch
      ? window.MCJAdminAuthFetch.getAccessToken()
      : localStorage.getItem("mcjAuthAccessToken") || sessionStorage.getItem("mcjAuthAccessToken") || "";
  }
  function api(action, body, method, timeoutMs) {
    var Auth = window.MCJAdminAuthFetch;
    var opts = {
      method: method || "POST",
      headers: Auth
        ? Auth.getAuthHeaders({ "Content-Type": "application/json", "x-mcj-admin-role": adminRole() })
        : {
            "Content-Type": "application/json",
            "x-mcj-admin-role": adminRole(),
            Accept: "application/json",
            Authorization: "Bearer " + adminToken(),
            "x-mcj-access-token": adminToken(),
          },
    };
    var fetchFn = Auth ? Auth.fetch : fetch;
    var ms = timeoutMs || (action === "create" || action === "update" ? 25000 : 45000);
    var controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    var timer = null;
    if (controller) {
      opts.signal = controller.signal;
      timer = setTimeout(function () {
        try {
          controller.abort();
        } catch (e) {}
      }, ms);
    }
    var done = function (p) {
      return p.finally(function () {
        if (timer) clearTimeout(timer);
      });
    };
    if (opts.method === "GET") {
      var q = "/api/admin/service-accounts?action=" + encodeURIComponent(action || "list");
      if (action === "attendance_history") {
        if (state.attendanceMonth) q += "&month=" + encodeURIComponent(state.attendanceMonth);
      }
      if (action === "payrolls_by_month" || action === "wages_by_month" || action === "list") {
        var wm = state.wageMonth || state.attendanceMonth;
        if (wm) q += "&month=" + encodeURIComponent(wm);
      }
      return done(fetchFn(q, opts).then(parse));
    }
    opts.body = JSON.stringify(Object.assign({ action: action }, body || {}));
    return done(
      fetchFn("/api/admin/service-accounts", opts)
        .then(parse)
        .catch(function (err) {
          if (err && (err.name === "AbortError" || /abort/i.test(String(err.message || "")))) {
            throw new Error("请求超时，请重试。若邮箱已存在请更换邮箱。");
          }
          throw err;
        })
    );
  }
  function parse(res) {
    return res.text().then(function (text) {
      var body = {};
      try {
        body = text ? JSON.parse(text) : {};
      } catch (e) {
        throw new Error("接口返回格式错误");
      }
      if (!res.ok || body.ok === false) {
        var msg = body.message || "请求失败：HTTP " + res.status;
        if (/邮箱已存在|already|exist|registered|duplicate|email_exists/i.test(msg)) {
          msg = "该邮箱已存在，请更换邮箱。";
        }
        throw new Error(msg);
      }
      return body;
    });
  }
  function money(v) {
    var n = Number(v || 0);
    return Number.isFinite(n) ? n.toFixed(2) : "0.00";
  }
  function currentMonth() {
    try {
      return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit" }).format(new Date()).slice(0, 7);
    } catch (e) {
      return new Date().toISOString().slice(0, 7);
    }
  }
  function panelFromHash() {
    var hash = (location.hash || "").replace("#", "");
    if (hash === "service-stats") return "wages";
    if (hash === "service-attendance") return "attendance";
    if (hash === "service-commission") return "commission";
    // Keep #service-accounts as section route only — do not auto-open accordion.
    return "";
  }
  function normalizeSectionHash() {
    // Accordion panel state must NOT own location.hash: admin-suite treats hash as
    // the active sidebar section and rewrites unknown hashes (and used to activate
    // empty #section-service-stats). Always stay on #service-accounts while here.
    var hash = (location.hash || "").replace("#", "");
    if (
      hash === "service-stats" ||
      hash === "service-commission" ||
      hash === "service-attendance" ||
      hash === "service-accounts"
    ) {
      try {
        if (hash !== "service-accounts") {
          history.replaceState(null, "", location.pathname + location.search + "#service-accounts");
        }
      } catch (e) {}
    }
  }
  function afterPanelOpen(name, opts) {
    opts = opts || {};
    if (!name) return;
    if (name === "commission" && typeof window.__MCJRenderCsCommission === "function") {
      try {
        window.__MCJRenderCsCommission();
      } catch (e) {}
    }
    if (name === "accounts" && typeof window.__MCJRenderCsDockRewards === "function") {
      try {
        window.__MCJRenderCsDockRewards();
      } catch (e) {}
    }
    // Only fetch attendance on user expand/refresh — not on every re-render (avoids loops).
    if (name === "attendance" && opts.fetchAttendance && !state.attendanceLoading) {
      loadAttendanceHistory(false);
    }
    if (name === "wages" && opts.fetchAttendance && !state.wageLoading) {
      loadWages(false);
    }
  }
  function setPanel(name, forceOpen) {
    var next = name || "";
    if (!forceOpen && state.openPanel === next) {
      state.openPanel = "";
    } else {
      state.openPanel = next;
    }
    normalizeSectionHash();
    render();
    afterPanelOpen(state.openPanel, { fetchAttendance: true });
  }
  function accordionShell(innerAccounts, innerCommission, innerWages, innerAttendance) {
    var tabs = [
      ["accounts", "客服账号", innerAccounts],
      ["commission", "佣金设置", innerCommission],
      ["wages", "工资中心", innerWages],
      ["attendance", "打卡查询", innerAttendance],
    ];
    return (
      '<section class="service-account-admin">' +
      '<header class="service-account-head"><div><h2>客服管理</h2><p>默认全部折叠；点击某一项展开，其余自动收起。</p></div></header>' +
      (state.error
        ? '<div class="admin-sync-note error">' +
          esc(state.error) +
          ' <button class="mini-btn" type="button" data-service-account-refresh>重试</button></div>'
        : "") +
      (state.message ? '<div class="admin-sync-note">' + esc(state.message) + "</div>" : "") +
      '<div class="cs-accordion" style="display:flex;flex-direction:column;gap:8px">' +
      tabs
        .map(function (t) {
          var open = state.openPanel === t[0];
          return (
            '<div class="cs-acc-item" data-cs-acc="' +
            t[0] +
            '">' +
            '<button type="button" class="mini-btn cs-acc-toggle' +
            (open ? " primary-lite" : "") +
            '" data-cs-panel="' +
            t[0] +
            '" aria-expanded="' +
            (open ? "true" : "false") +
            '">' +
            "<span>" +
            esc(t[1]) +
            "</span><span aria-hidden=\"true\">" +
            (open ? "▾" : "▸") +
            "</span></button>" +
            (open ? '<div class="cs-acc-body" style="padding:12px 14px 16px">' + t[2] + "</div>" : "") +
            "</div>"
          );
        })
        .join("") +
      "</div></section>"
    );
  }
  function accountsBodyHtml() {
    return (
      '<div style="display:flex;justify-content:flex-end;margin:0 0 12px"><button class="primary-btn" type="button" data-service-account-new>+ 新建客服账号</button></div>' +
      '<div class="service-account-form-shell" data-service-account-editor hidden></div>' +
      (state.loading ? '<div class="empty">Loading… 正在读取客服账号...</div>' : "") +
      '<div class="table-wrap service-account-table-wrap sa-desktop-only"><table class="service-account-table"><thead><tr><th>客服姓名</th><th>客服编号</th><th>登录邮箱</th><th>当前状态</th><th>在线状态</th><th>今日订单</th><th>今日接待</th><th>今日工作时长</th><th>操作</th></tr></thead><tbody>' +
      rowsHtml() +
      '</tbody></table></div>' +
      '<div class="sa-mobile-cards sa-mobile-only" aria-label="客服账号列表">' +
      cardsHtml() +
      "</div>" +
      '<div id="csDockRewardMount" class="cs-reward-mount"></div>'
    );
  }
  function enforceMobileCsLayout() {
    try {
      var narrow = typeof window.matchMedia === "function" && window.matchMedia("(max-width: 900px)").matches;
      if (!narrow) return;
      document.querySelectorAll(".service-account-table-wrap.sa-desktop-only, .sa-desktop-only.service-account-table-wrap").forEach(function (el) {
        el.style.setProperty("display", "none", "important");
        el.setAttribute("hidden", "");
        el.setAttribute("aria-hidden", "true");
      });
      document.querySelectorAll(".sa-mobile-cards").forEach(function (el) {
        el.style.setProperty("display", "grid", "important");
        el.removeAttribute("hidden");
        el.setAttribute("aria-hidden", "false");
      });
    } catch (e) {}
  }
  function commissionBodyHtml() {
    return '<div id="csCommissionMount"><div class="empty">Loading… 正在加载佣金设置...</div></div>';
  }
  var commissionState = { loading: false, saving: false, error: "", message: "", config: null };
  function commissionField(label, name, value, hint) {
    return (
      '<label style="display:flex;flex-direction:column;gap:4px;min-width:140px;flex:1"><span>' +
      esc(label) +
      '</span><input type="number" step="0.01" name="' +
      esc(name) +
      '" value="' +
      esc(value == null ? "" : value) +
      '">' +
      (hint ? '<small class="muted">' + esc(hint) + "</small>" : "") +
      "</label>"
    );
  }
  function renderCsCommission() {
    var mount = document.getElementById("csCommissionMount");
    if (!mount) return;
    if (commissionState.loading && !commissionState.config) {
      mount.innerHTML = '<div class="empty">Loading… 正在加载佣金设置...</div>';
      return;
    }
    if (commissionState.error && !commissionState.config) {
      mount.innerHTML =
        '<div class="admin-sync-note error">' +
        esc(commissionState.error) +
        ' <button class="mini-btn" type="button" data-cs-commission-reload>重试</button></div>';
      return;
    }
    var c = commissionState.config || {};
    mount.innerHTML =
      (commissionState.message ? '<div class="admin-sync-note">' + esc(commissionState.message) + "</div>" : "") +
      (commissionState.error ? '<div class="admin-sync-note error">' + esc(commissionState.error) + "</div>" : "") +
      '<form data-cs-commission-form style="display:flex;flex-direction:column;gap:12px">' +
      '<div style="display:flex;flex-wrap:wrap;gap:12px">' +
      commissionField("底薪 (RM)", "baseSalary", c.baseSalary, "") +
      commissionField("全勤奖励", "attendanceBonus", c.attendanceBonus, "") +
      commissionField("接待奖励", "receptionBonus", c.receptionBonus, "") +
      commissionField("每单提成 (RM)", "orderCommission", c.orderCommission, "") +
      commissionField("提成比例 %", "commissionPercent", c.commissionPercent, "") +
      "</div>" +
      '<div style="display:flex;flex-wrap:wrap;gap:12px">' +
      commissionField("夜班补贴", "nightShiftAllowance", c.nightShiftAllowance, "") +
      commissionField("加班补贴", "overtimeAllowance", c.overtimeAllowance, "") +
      commissionField("其他调整", "otherAdjustment", c.otherAdjustment, "") +
      commissionField("标准出勤天数", "standardDays", c.standardDays, "") +
      commissionField("迟到宽限(分)", "graceMinutes", c.graceMinutes, "") +
      "</div>" +
      '<div style="display:flex;gap:16px;flex-wrap:wrap">' +
      '<label><input type="checkbox" name="settleOnOrderComplete" ' +
      (c.settleOnOrderComplete !== false ? "checked" : "") +
      "> 订单完成后结算提成</label>" +
      '<label><input type="checkbox" name="settleOnPayment" ' +
      (c.settleOnPayment ? "checked" : "") +
      "> 确认付款时结算</label>" +
      '<label><input type="checkbox" name="clawbackOnRefund" ' +
      (c.clawbackOnRefund !== false ? "checked" : "") +
      "> 退款时收回提成</label>" +
      "</div>" +
      '<div><button class="primary-btn" type="submit"' +
      (commissionState.saving ? " disabled" : "") +
      ">" +
      (commissionState.saving ? "保存中…" : "保存佣金设置") +
      "</button></div></form>";
  }
  function loadCsCommission() {
    commissionState.loading = true;
    commissionState.error = "";
    renderCsCommission();
    api("commission_config", null, "GET")
      .then(function (res) {
        commissionState.loading = false;
        commissionState.config = res.config || {};
        renderCsCommission();
      })
      .catch(function (err) {
        commissionState.loading = false;
        commissionState.error = err.message || "佣金设置加载失败";
        renderCsCommission();
      });
  }
  function saveCsCommission(form) {
    var fd = new FormData(form);
    var payload = {
      baseSalary: fd.get("baseSalary"),
      attendanceBonus: fd.get("attendanceBonus"),
      receptionBonus: fd.get("receptionBonus"),
      orderCommission: fd.get("orderCommission"),
      commissionPercent: fd.get("commissionPercent"),
      nightShiftAllowance: fd.get("nightShiftAllowance"),
      overtimeAllowance: fd.get("overtimeAllowance"),
      otherAdjustment: fd.get("otherAdjustment"),
      standardDays: fd.get("standardDays"),
      graceMinutes: fd.get("graceMinutes"),
      settleOnOrderComplete: !!(form.querySelector('[name="settleOnOrderComplete"]') || {}).checked,
      settleOnPayment: !!(form.querySelector('[name="settleOnPayment"]') || {}).checked,
      clawbackOnRefund: !!(form.querySelector('[name="clawbackOnRefund"]') || {}).checked,
    };
    commissionState.saving = true;
    commissionState.message = "";
    commissionState.error = "";
    renderCsCommission();
    api("save_commission_config", payload)
      .then(function (res) {
        commissionState.saving = false;
        commissionState.config = res.config || payload;
        commissionState.message = res.message || "佣金设置已保存";
        renderCsCommission();
      })
      .catch(function (err) {
        commissionState.saving = false;
        commissionState.error = err.message || "保存失败";
        renderCsCommission();
      });
  }
  window.__MCJRenderCsCommission = function () {
    if (!commissionState.config && !commissionState.loading) loadCsCommission();
    else renderCsCommission();
  };
  function wageStatusLabel(row) {
    if (row && row.wageStatusLabel) return row.wageStatusLabel;
    var d = (row && row.wageDetail) || {};
    var raw = String((row && (row.wageStatus || row.salaryStatus)) || d.status || "pending_review").toLowerCase();
    if (raw === "completed" || raw === "客服已确认收款") return "客服已确认收款";
    if (raw === "paid" || raw === "paid_pending_receipt" || raw === "paying" || raw === "已发放") return "已发放";
    if (raw === "approved" || raw === "approved_pending_pay" || raw === "pending_payment" || raw === "已确认工资" || raw === "已审核")
      return "已确认工资";
    return "待审核";
  }
  function wageCardHtml(row) {
    var d = row.wageDetail || {};
    var reception = d.receptionBonus != null ? d.receptionBonus : row.receptionBonus;
    var attendance = d.attendanceBonus != null ? d.attendanceBonus : row.attendanceBonus;
    var night = d.nightShiftAllowance != null ? d.nightShiftAllowance : row.nightShiftAllowance;
    var overtime = d.overtimeAllowance != null ? d.overtimeAllowance : 0;
    var other = d.otherAdjustment != null ? d.otherAdjustment : row.otherAdjustment;
    var net = row.netSalaryRm != null ? row.netSalaryRm : row.estimatedSalary;
    var pid = row.payrollId || "";
    return (
      '<article class="sa-card cs-wage-card" data-cs-wage-staff="' +
      esc(row.id) +
      '">' +
      '<div class="sa-card-head"><strong class="sa-card-name">' +
      esc(row.name || "-") +
      '</strong><span class="sa-card-status">' +
      esc(wageStatusLabel(row)) +
      "</span></div>" +
      '<div class="sa-card-meta">' +
      "<div><span>底薪</span><strong>" +
      esc(money(row.baseSalary)) +
      "</strong></div>" +
      "<div><span>全勤奖励</span><strong>" +
      esc(money(attendance)) +
      "</strong></div>" +
      "<div><span>接待奖励</span><strong>" +
      esc(money(reception)) +
      "</strong></div>" +
      "<div><span>订单提成</span><strong>" +
      esc(money(row.orderCommission)) +
      "</strong></div>" +
      "<div><span>夜班补贴</span><strong>" +
      esc(money(night)) +
      "</strong></div>" +
      "<div><span>加班补贴</span><strong>" +
      esc(money(overtime)) +
      "</strong></div>" +
      "<div><span>扣款</span><strong>" +
      esc(money(row.penaltyTotal)) +
      "</strong></div>" +
      "<div><span>其他调整</span><strong>" +
      esc(money(other)) +
      "</strong></div>" +
      "<div><span>实发</span><strong>" +
      esc(money(net)) +
      "</strong></div>" +
      (row.adjustReason ? "<div><span>调整原因</span><strong>" + esc(row.adjustReason) + "</strong></div>" : "") +
      "</div>" +
      '<div class="service-account-actions sa-card-actions cs-wage-actions">' +
      '<button class="mini-btn" type="button" data-cs-wage-create="' +
      esc(row.id) +
      '">生成工资单</button>' +
      '<button class="mini-btn" type="button" data-cs-wage-adjust="' +
      esc(pid || row.id) +
      '" data-staff="' +
      esc(row.id) +
      '"' +
      (row.locked && pid ? "" : "") +
      ">人工调整</button>" +
      '<button class="mini-btn primary-lite" type="button" data-cs-wage-confirm="' +
      esc(pid) +
      '"' +
      (pid ? "" : " disabled") +
      ">确认工资</button>" +
      '<button class="mini-btn" type="button" data-cs-wage-pay="' +
      esc(pid) +
      '"' +
      (pid ? "" : " disabled") +
      ">登记已付款</button>" +
      "</div></article>"
    );
  }
  function wagesBodyHtml() {
    var month = state.wageMonth || currentMonth();
    var list = state.wageLoaded ? state.wageRows : state.rows;
    return (
      '<header class="service-account-head" style="margin:0 0 12px"><div><h3 style="margin:0">客服工资中心</h3><p style="margin:4px 0 0">按月查询 · 卡片展示 · 状态：待审核→已确认工资→已发放→客服已确认收款。扣款/全勤等规则取佣金配置，禁止写死标准。</p></div><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><input type="month" data-cs-wage-month value="' +
      esc(month) +
      '"><button class="mini-btn primary-lite" type="button" data-cs-wage-export>导出 CSV</button><button class="mini-btn" type="button" data-cs-wage-refresh>刷新</button></div></header>' +
      (state.wageLoading || (state.loading && !state.wageLoaded) ? '<div class="empty">Loading… 正在读取工资数据...</div>' : "") +
      (state.wageError
        ? '<div class="admin-sync-note error">' +
          esc(state.wageError) +
          ' <button class="mini-btn" type="button" data-cs-wage-refresh>重试</button></div>'
        : "") +
      '<div class="cs-wage-cards" aria-label="客服工资卡片">' +
      (list && list.length
        ? list.map(wageCardHtml).join("")
        : '<div class="empty">该月暂无客服工资数据</div>') +
      "</div>"
    );
  }
  function attendanceSummaryHtml() {
    var items = (state.wageLoaded ? state.wageRows : state.rows || []).filter(function (r) {
      return r && r.attendanceSummary;
    });
    if (!items.length) items = (state.rows || []).filter(function (r) {
      return r && r.attendanceSummary;
    });
    if (!items.length) return "";
    return (
      '<div class="cs-att-summary-grid">' +
      items
        .map(function (r) {
          var s = r.attendanceSummary || {};
          var cfg = r.shiftConfig || {};
          var schedule =
            cfg.attendanceEnabled === false
              ? "考勤关闭"
              : (cfg.shiftStart || "09:00") +
                "–" +
                (cfg.shiftEnd || "18:00") +
                (Array.isArray(cfg.workDays) && cfg.workDays.length
                  ? " · 周" +
                    cfg.workDays
                      .map(function (d) {
                        return WEEKDAY_LABELS[d];
                      })
                      .join("")
                  : " · 默认周一至五");
          return (
            '<div class="sa-card cs-att-summary-card" data-cs-attendance-summary="' +
            esc(r.id) +
            '">' +
            "<strong>" +
            esc(r.name || "-") +
            "</strong>" +
            '<div class="muted">' +
            esc(schedule) +
            "</div>" +
            '<div class="cs-att-metrics">' +
            "<span>应出勤 " +
            esc(s.expected != null ? s.expected : "-") +
            "</span><span>实际 " +
            esc(s.actual != null ? s.actual : s.normal || 0) +
            "</span><span>缺勤 " +
            esc(s.absent != null ? s.absent : s.missing || 0) +
            "</span><span>迟到 " +
            esc(s.late || 0) +
            "</span><span>早退 " +
            esc(s.early || 0) +
            "</span><span>休息日 " +
            esc(s.restDayCount || 0) +
            "</span>" +
            (s.unverified ? '<span class="warn">待核实</span>' : "") +
            "</div>" +
            '<div class="service-account-actions sa-card-actions" style="margin-top:8px">' +
            '<button class="mini-btn" type="button" data-cs-att-makeup="' +
            esc(r.id) +
            '">补卡</button>' +
            '<button class="mini-btn" type="button" data-cs-att-leave="' +
            esc(r.id) +
            '">登记请假</button>' +
            '<button class="mini-btn" type="button" data-cs-att-exception="' +
            esc(r.id) +
            '">异常确认</button>' +
            "</div></div>"
          );
        })
        .join("") +
      "</div>"
    );
  }
  function attendanceBodyHtml() {
    var history = state.attendanceHistory.length
      ? state.attendanceHistory
      : state.attendanceLoaded
        ? []
        : buildLocalAttendanceHistory();
    return (
      '<header class="service-account-head" style="margin:0 0 12px"><div><h3 style="margin:0">打卡查询</h3><p style="margin:4px 0 0">按客服实际排班统计；未来日期与未结束班次不提前判缺勤；缺历史数据标待核实。</p></div><div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><input type="month" data-cs-attendance-month value="' +
      esc(state.attendanceMonth || currentMonth()) +
      '"><button class="mini-btn primary-lite" type="button" data-cs-attendance-export>导出 CSV</button><button class="mini-btn" type="button" data-cs-attendance-refresh>刷新</button></div></header>' +
      (state.attendanceLoading ? '<div class="empty">Loading… 加载打卡历史...</div>' : "") +
      (state.attendanceError
        ? '<div class="admin-sync-note error">' +
          esc(state.attendanceError) +
          ' <button class="mini-btn" type="button" data-cs-attendance-refresh>重试</button></div>'
        : "") +
      attendanceSummaryHtml() +
      '<div class="table-wrap service-account-table-wrap cs-att-table-wrap sa-desktop-only"><table class="service-account-table"><thead><tr><th>客服</th><th>日期</th><th>班次类型</th><th>上班时间</th><th>下班时间</th><th>工时</th><th>迟到</th><th>早退</th><th>状态</th></tr></thead><tbody>' +
      (state.attendanceLoading
        ? '<tr><td colspan="9"><div class="empty">Loading…</div></td></tr>'
        : history.length
          ? history
              .map(function (h) {
                return (
                  "<tr><td>" +
                  esc(h.serviceName || h.name || "-") +
                  "</td><td>" +
                  esc(h.date || "-") +
                  "</td><td>" +
                  esc(h.sessionTypeLabel || h.sessionType || "正常班") +
                  "</td><td>" +
                  esc(h.clockInText || "-") +
                  "</td><td>" +
                  esc(h.clockOutText || "-") +
                  "</td><td>" +
                  esc(h.workHours != null ? h.workHours : "-") +
                  "</td><td>" +
                  esc(h.isLate ? "是(" + (h.lateMinutes || 0) + "分)" : "否") +
                  "</td><td>" +
                  esc(h.isEarlyLeave ? "是(" + (h.earlyLeaveMinutes || 0) + "分)" : "否") +
                  "</td><td>" +
                  esc(h.attendanceStatus || "-") +
                  "</td></tr>"
                );
              })
              .join("")
          : '<tr><td colspan="9"><div class="empty">本月暂无打卡历史</div></td></tr>') +
      "</tbody></table></div>" +
      '<div class="cs-att-mobile-cards sa-mobile-only">' +
      (history.length
        ? history
            .map(function (h) {
              return (
                '<article class="sa-card"><strong>' +
                esc(h.serviceName || h.name || "-") +
                "</strong><div class=\"sa-card-meta\">" +
                "<div><span>日期</span><strong>" +
                esc(h.date || "-") +
                "</strong></div>" +
                "<div><span>班次</span><strong>" +
                esc(h.sessionTypeLabel || "正常班") +
                "</strong></div>" +
                "<div><span>上班</span><strong>" +
                esc(h.clockInText || "-") +
                "</strong></div>" +
                "<div><span>下班</span><strong>" +
                esc(h.clockOutText || "-") +
                "</strong></div>" +
                "<div><span>状态</span><strong>" +
                esc(h.attendanceStatus || "-") +
                "</strong></div></div></article>"
              );
            })
            .join("")
        : '<div class="empty">本月暂无打卡历史</div>') +
      "</div>"
    );
  }
  function render() {
    var target = document.getElementById("serviceAccountManagement");
    if (!target) return;
    target.innerHTML = accordionShell(accountsBodyHtml(), commissionBodyHtml(), wagesBodyHtml(), attendanceBodyHtml());
    var stats = document.getElementById("serviceWorkStats");
    if (stats) stats.innerHTML = "";
    if (!state.loaded && !state.loading) load();
    // Remount panel widgets after innerHTML wipe (no attendance refetch here).
    afterPanelOpen(state.openPanel);
    enforceMobileCsLayout();
  }
  function rowsHtml() {
    if (state.loading) return '<tr><td colspan="9"><div class="empty">正在读取客服账号...</div></td></tr>';
    if (!state.rows.length)
      return '<tr><td colspan="9"><div class="empty">暂无客服账号，点击右上角“新建客服账号”创建。</div></td></tr>';
    return state.rows
      .map(function (row) {
        var rawEmail = row.rawEmail || row.email || row.account || "";
        var loginEmail = publicEmailLabel(row.loginEmail != null ? row.loginEmail : row.email);
        var csCode = row.csCode || formatCsCode(row);
        var online = onlineStatusLabel(row);
        var phone = row.phone || row.mobile || row.contactPhone || row.contact_phone || "";
        return (
          '<tr data-service-account-row="' +
          esc(row.id) +
          '">' +
          '<td data-label="客服姓名">' +
          esc(row.name || "-") +
          "</td>" +
          '<td data-label="客服编号">' +
          esc(csCode) +
          "</td>" +
          '<td data-label="登录邮箱"><span class="sa-cell-wrap">' +
          esc(loginEmail) +
          "</span></td>" +
          '<td data-label="当前状态">' +
          statusChip(row.status) +
          "</td>" +
          '<td data-label="在线状态">' +
          statusChip(online) +
          "</td>" +
          '<td data-label="今日订单">' +
          esc(row.todayOrders || 0) +
          "</td>" +
          '<td data-label="今日接待">' +
          esc(row.todayReceptions || 0) +
          "</td>" +
          '<td data-label="今日工作时长">' +
          esc(workHoursLabel(row)) +
          "</td>" +
          '<td data-label="操作"><div class="service-account-actions"><button class="mini-btn" type="button" data-service-account-view="' +
          esc(row.id) +
          '">查看</button><button class="mini-btn" type="button" data-service-account-edit="' +
          esc(row.id) +
          '">编辑</button><button class="mini-btn" type="button" data-service-account-reset="' +
          esc(row.id) +
          '">重置密码</button><button class="mini-btn" type="button" data-service-account-toggle="' +
          esc(row.id) +
          '" data-next-status="' +
          (row.status === "启用" ? "停用" : "启用") +
          '">' +
          (row.status === "启用" ? "停用" : "启用") +
          '</button><button class="mini-btn danger" type="button" data-service-account-delete="' +
          esc(row.id) +
          '">删除</button></div>' +
          adminDevInfoHtml([
            ["Internal ID", row.id],
            ["Auth UID", row.id],
            ["开发登录账号", isDevLogin(rawEmail) || isDbUuid(rawEmail) ? rawEmail : ""],
            ["开发邮箱", isDevLogin(rawEmail) ? rawEmail : ""],
            ["手机号", phone],
          ]) +
          "</td></tr>"
        );
      })
      .join("");
  }

  function cardsHtml() {
    if (state.loading) return '<div class="empty">正在读取客服账号...</div>';
    if (!state.rows.length) return '<div class="empty">暂无客服账号，点击右上角“新建客服账号”创建。</div>';
    return state.rows
      .map(function (row) {
        var rawEmail = row.rawEmail || row.email || row.account || "";
        var loginEmail = publicEmailLabel(row.loginEmail != null ? row.loginEmail : row.email);
        var csCode = row.csCode || formatCsCode(row);
        var online = onlineStatusLabel(row);
        var phone = row.phone || row.mobile || row.contactPhone || row.contact_phone || "";
        return (
          '<article class="sa-card" data-service-account-row="' +
          esc(row.id) +
          '">' +
          '<div class="sa-card-head"><strong class="sa-card-name">' +
          esc(row.name || "-") +
          '</strong><span class="sa-card-status">' +
          statusChip(row.status) +
          "</span></div>" +
          '<div class="sa-card-meta">' +
          '<div><span>账号</span><strong class="sa-cell-wrap">' +
          esc(loginEmail) +
          "</strong></div>" +
          "<div><span>编号</span><strong>" +
          esc(csCode) +
          "</strong></div>" +
          (phone
            ? "<div><span>手机</span><strong class=\"sa-cell-wrap\">" + esc(phone) + "</strong></div>"
            : "") +
          "<div><span>在线</span><strong>" +
          esc(online) +
          "</strong></div>" +
          "<div><span>今日订单</span><strong>" +
          esc(row.todayOrders || 0) +
          "</strong></div>" +
          "<div><span>今日接待</span><strong>" +
          esc(row.todayReceptions || 0) +
          "</strong></div>" +
          "<div><span>工作时长</span><strong>" +
          esc(workHoursLabel(row)) +
          "</strong></div>" +
          '<div><span>角色</span><strong>客服</strong></div>' +
          "</div>" +
          '<details class="sa-card-dev"><summary>账号内部标识</summary>' +
          adminDevInfoHtml([
            ["Internal ID", row.id],
            ["Auth UID", row.id],
            ["开发登录账号", isDevLogin(rawEmail) || isDbUuid(rawEmail) ? rawEmail : ""],
            ["开发邮箱", isDevLogin(rawEmail) ? rawEmail : ""],
          ]) +
          "</details>" +
          '<div class="service-account-actions sa-card-actions">' +
          '<button class="mini-btn" type="button" data-service-account-view="' +
          esc(row.id) +
          '">查看</button>' +
          '<button class="mini-btn" type="button" data-service-account-edit="' +
          esc(row.id) +
          '">编辑</button>' +
          '<button class="mini-btn" type="button" data-service-account-reset="' +
          esc(row.id) +
          '">重置密码</button>' +
          '<button class="mini-btn" type="button" data-service-account-toggle="' +
          esc(row.id) +
          '" data-next-status="' +
          (row.status === "启用" ? "停用" : "启用") +
          '">' +
          (row.status === "启用" ? "停用" : "启用") +
          "</button>" +
          '<button class="mini-btn danger" type="button" data-service-account-delete="' +
          esc(row.id) +
          '">删除</button>' +
          "</div></article>"
        );
      })
      .join("");
  }
  function load() {
    state.loading = true;
    render();
    api("list", {}, "GET")
      .then(function (res) {
        state.rows = dedupeServiceRows(res.accounts || []);
        state.storage = res.storage || "";
        state.error = "";
        if (res.message) state.message = res.message;
        state.loaded = true;
      })
      .catch(function (err) {
        state.rows = [];
        state.error = err.message || "客服账号读取失败";
        state.loaded = true;
      })
      .finally(function () {
        state.loading = false;
        render();
      });
  }
  function loadAttendanceHistory(force) {
    if (state.attendanceLoading && !force) return;
    state.attendanceLoading = true;
    state.attendanceError = "";
    render();
    api("attendance_history", {}, "GET")
      .then(function (res) {
        var hist = res.history || [];
        var seenH = Object.create(null);
        state.attendanceHistory = hist.filter(function (h) {
          var key = [h.staffId||h.customerServiceId||h.name||'', h.date||'', h.clockInAt||h.clockInText||'', h.clockOutAt||h.clockOutText||''].join('|');
          if (seenH[key]) return false;
          seenH[key] = 1;
          return true;
        });
        state.attendanceError = "";
        state.attendanceLoaded = true;
      })
      .catch(function (err) {
        state.attendanceHistory = [];
        state.attendanceError = (err && err.message) || "打卡历史读取失败";
        state.attendanceLoaded = true;
      })
      .finally(function () {
        state.attendanceLoading = false;
        render();
      });
  }
  function find(id) {
    return (
      state.rows.find(function (row) {
        return String(row.id) === String(id) || String(row.account) === String(id);
      }) || null
    );
  }
  function editor(row, readonly) {
    var isEdit = !!row;
    var rawEmail = (row && (row.rawEmail || row.email || row.account)) || "";
    var emailValue = isDevLogin(rawEmail) && readonly ? "" : isDevLogin(rawEmail) ? rawEmail : rawEmail;
    var emailShown = readonly ? publicEmailLabel(rawEmail) : emailValue;
    var csCode = row ? row.csCode || formatCsCode(row) : "";
    return (
      '<form class="service-account-form" data-service-account-form data-edit-id="' +
      esc((row && row.id) || "") +
      '"><div class="service-account-form-head"><div><h3>' +
      (readonly ? "客服账号详情" : isEdit ? "编辑客服账号" : "新建客服账号") +
      '</h3><p>密码只写入服务端哈希，不会在后台明文展示。</p></div><button class="mini-btn" type="button" data-service-account-cancel>关闭</button></div><div class="form-grid"><label>客服姓名<input name="name" value="' +
      esc((row && row.name) || "") +
      '" ' +
      (readonly ? "readonly" : "required") +
      '></label><label>客服编号<input value="' +
      esc(csCode || (isEdit ? "未分配" : "保存后按姓名生成")) +
      '" readonly></label><label>登录邮箱<input name="email" type="email" value="' +
      esc(readonly ? (emailShown === "未绑定邮箱" ? "" : emailShown) : emailValue) +
      '" placeholder="' +
      (readonly && emailShown === "未绑定邮箱" ? "未绑定邮箱" : "真实登录邮箱") +
      '" ' +
      (readonly ? "readonly" : isEdit ? "" : "required") +
      '></label><input type="hidden" name="account" value="' +
      esc(rawEmail || emailValue || "") +
      '"><label>初始密码<input name="password" type="password" placeholder="' +
      (isEdit ? "留空则不修改密码" : "至少 8 位") +
      '" ' +
      (!isEdit && !readonly ? "required" : "") +
      " " +
      (readonly ? "readonly" : "") +
      '></label><label>手机号码，可选<input name="phone" value="' +
      esc((row && row.phone) || "") +
      '" ' +
      (readonly ? "readonly" : "") +
      '></label><label>账号状态<select name="status" ' +
      (readonly ? "disabled" : "") +
      '><option value="启用" ' +
      (!row || row.status === "启用" ? "selected" : "") +
      '>启用</option><option value="停用" ' +
      (row && row.status === "停用" ? "selected" : "") +
      '>停用</option></select></label>' +
      shiftFieldsHtml(row, readonly) +
      '<label class="wide">备注，可选<textarea name="remark" ' +
      (readonly ? "readonly" : "") +
      ">" +
      esc((row && row.remark) || "") +
      "</textarea></label></div>" +
      (row
        ? adminDevInfoHtml([
            ["Internal ID", row.id],
            ["Auth UID", row.id],
            ["开发登录账号", isDevLogin(rawEmail) || isDbUuid(String(row.account || "")) ? rawEmail || row.account : ""],
            ["开发邮箱", isDevLogin(rawEmail) ? rawEmail : ""],
          ])
        : "") +
      (readonly
        ? ""
        : '<div class="row"><button class="primary-btn" type="submit"' +
          (state.saving ? " disabled" : "") +
          ">" +
          (state.saving ? "保存中..." : "保存客服账号") +
          '</button><button class="ghost-btn" type="button" data-service-account-cancel>取消</button></div>') +
      '<div class="admin-sync-note error" data-service-account-form-error hidden style="margin-top:10px"></div>' +
      "</form>"
    );
  }
  var WEEKDAY_LABELS = ["日", "一", "二", "三", "四", "五", "六"];
  function shiftFieldsHtml(row, readonly) {
    var cfg = (row && row.shiftConfig) || {};
    var dis = readonly ? " disabled" : "";
    var days = Array.isArray(cfg.workDays) ? cfg.workDays.map(Number) : [];
    var audit = cfg.updatedAt
      ? "最后修改：" + fmtAuditTime(cfg.updatedAt) + (cfg.updatedByName ? " · " + cfg.updatedByName : "")
      : "尚未单独设置，沿用全局默认（09:00–18:00、按标准出勤天数）";
    return (
      '<label>个人底薪 (RM)<input name="baseSalary" type="number" min="0" step="0.01" inputmode="decimal" value="' +
      esc(cfg.baseSalarySet ? cfg.baseSalary : "") +
      '" placeholder="' +
      esc(cfg.baseSalarySet ? "" : "留空沿用全局 RM " + (cfg.baseSalary || 0)) +
      '"' +
      dis +
      '></label><label>考勤开关<select name="attendanceEnabled"' +
      dis +
      '><option value="1"' +
      (cfg.attendanceEnabled !== false ? " selected" : "") +
      '>开启（统计迟到/早退/缺卡）</option><option value="0"' +
      (cfg.attendanceEnabled === false ? " selected" : "") +
      ">关闭（只记工时）</option></select></label><label>上班时间<input name=\"shiftStart\" type=\"time\" value=\"" +
      esc(cfg.shiftStart || "09:00") +
      '"' +
      dis +
      '></label><label>下班时间<input name="shiftEnd" type="time" value="' +
      esc(cfg.shiftEnd || "18:00") +
      '"' +
      dis +
      '></label><div class="wide" data-sa-workdays><span>工作日（不勾选 = 按标准出勤天数）</span><div style="display:flex;flex-wrap:wrap;gap:6px 12px;margin-top:6px">' +
      [1, 2, 3, 4, 5, 6, 0]
        .map(function (d) {
          return (
            '<label style="display:inline-flex;align-items:center;gap:4px;min-height:32px"><input type="checkbox" name="workDay" value="' +
            d +
            '"' +
            (days.indexOf(d) >= 0 ? " checked" : "") +
            dis +
            ">周" +
            WEEKDAY_LABELS[d] +
            "</label>"
          );
        })
        .join("") +
      '</div><input type="hidden" name="workDaysField" value="1"><small style="display:block;margin-top:6px;opacity:.75">' +
      esc(audit) +
      "</small></div>"
    );
  }
  function fmtAuditTime(iso) {
    try {
      return new Intl.DateTimeFormat("zh-CN", {
        timeZone: "Asia/Kuala_Lumpur",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
      }).format(new Date(iso));
    } catch (e) {
      return String(iso || "");
    }
  }
  function editorTitle(row, readonly) {
    if (readonly) return "查看客服";
    return row ? "编辑客服" : "新建客服";
  }
  function openEditor(row, readonly) {
    var html = editor(row, readonly);
    var title = editorTitle(row, readonly);
    if (window.MCJAdminOverlay) {
      window.MCJAdminOverlay.open({ title: title, html: html, onClose: function () {} });
      return;
    }
    var box = document.querySelector("[data-service-account-editor]");
    if (!box) return;
    box.hidden = false;
    box.innerHTML = html;
    if (window.MCJAdminForms && window.MCJAdminForms.enhance) window.MCJAdminForms.enhance(box);
  }
  function closeEditor() {
    if (window.MCJAdminOverlay && window.MCJAdminOverlay.isOpen && window.MCJAdminOverlay.isOpen()) {
      window.MCJAdminOverlay.close();
      return;
    }
    var box = document.querySelector("[data-service-account-editor]");
    if (box) {
      box.hidden = true;
      box.innerHTML = "";
    }
  }
  function setFormError(form, message) {
    var box = form && form.querySelector("[data-service-account-form-error]");
    if (!box) return;
    if (message) {
      box.hidden = false;
      box.textContent = message;
    } else {
      box.hidden = true;
      box.textContent = "";
    }
  }
  function submit(form) {
    if (state.saving) return;
    var fd = new FormData(form),
      id = form.dataset.editId || "",
      payload = { id: id };
    fd.forEach(function (v, k) {
      payload[k] = String(v || "").trim();
    });
    if (payload.workDaysField) {
      payload.workDays = fd.getAll("workDay").map(Number);
      delete payload.workDay;
      delete payload.workDaysField;
    }
    if (!id && payload.account && !payload.email) payload.email = payload.account;
    if (!id && payload.email && !payload.account) payload.account = payload.email;
    var action = id ? "update" : "create";
    var btn = form.querySelector('[type="submit"]');
    var defaultLabel = "保存客服账号";
    state.saving = true;
    setFormError(form, "");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "保存中...";
    }
    api(action, payload)
      .then(function (res) {
        var msg = res.message || "已保存";
        state.message = msg;
        state.error = "";
        toast(msg, false);
        closeEditor();
        state.saving = false;
        if (state.openPanel !== "accounts") state.openPanel = "accounts";
        return load();
      })
      .catch(function (err) {
        var msg = err.message || "保存失败";
        if (/邮箱已存在|already|exist|registered|duplicate/i.test(msg)) {
          msg = "该邮箱已存在，请更换邮箱。";
        }
        state.saving = false;
        state.error = msg;
        setFormError(form, msg);
        toast(msg, true);
        if (btn) {
          btn.disabled = false;
          btn.textContent = defaultLabel;
        }
      })
      .finally(function () {
        state.saving = false;
        if (btn && document.body.contains(btn)) {
          btn.disabled = false;
          if (btn.textContent === "保存中...") btn.textContent = defaultLabel;
        }
      });
  }
  function resetPassword(id) {
    var password = prompt("请输入新密码（至少 8 位）");
    if (!password) return;
    api("reset_password", { id: id, password: password })
      .then(function (res) {
        state.message = res.message || "密码已重置";
        toast(state.message, false);
        return load();
      })
      .catch(function (err) {
        state.error = err.message;
        toast(err.message, true);
        render();
      });
  }
  function toggle(id, status) {
    api("toggle", { id: id, status: status })
      .then(function (res) {
        state.message = res.message || "状态已更新";
        return load();
      })
      .catch(function (err) {
        state.error = err.message;
        toast(err.message, true);
        render();
      });
  }
  function remove(id) {
    if (!confirm("确认删除该客服账号？删除后该账号无法登录客服端。")) return;
    api("delete", { id: id })
      .then(function (res) {
        state.message = res.message || "客服账号已删除";
        toast(state.message, false);
        return load();
      })
      .catch(function (err) {
        state.error = err.message;
        toast(err.message, true);
        render();
      });
  }
  function loadWages(force) {
    if (state.wageLoading && !force) return;
    state.wageLoading = true;
    state.wageError = "";
    if (!state.wageMonth) state.wageMonth = currentMonth();
    render();
    api("payrolls_by_month", null, "GET")
      .then(function (res) {
        state.wageRows = dedupeServiceRows(res.accounts || []);
        state.wageError = "";
        state.wageLoaded = true;
      })
      .catch(function (err) {
        state.wageRows = [];
        state.wageError = err.message || "工资加载失败";
        state.wageLoaded = true;
      })
      .finally(function () {
        state.wageLoading = false;
        render();
      });
  }
  function financeApi(action, payload) {
    return fetch("/api/admin/finance", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: "Bearer " + adminToken(),
        "x-mcj-access-token": adminToken(),
      },
      body: JSON.stringify(Object.assign({ action: action }, payload || {})),
    }).then(function (r) {
      return r.json().then(function (j) {
        if (!r.ok || j.ok === false) throw new Error((j && j.message) || "财务接口失败");
        return j;
      });
    });
  }
  function exportWageCsv() {
    var headers = ["月份", "客服", "底薪", "接待奖励", "订单提成", "夜班补贴", "加班补贴", "全勤奖励", "扣款", "其他调整", "实发工资", "状态", "调整原因", "明细"];
    var lines = [headers.join(",")];
    var month = state.wageMonth || currentMonth();
    (state.wageRows.length ? state.wageRows : state.rows || []).forEach(function (row) {
      var d = row.wageDetail || {};
      lines.push(
        [
          month,
          row.name || "-",
          money(row.baseSalary),
          money(d.receptionBonus != null ? d.receptionBonus : row.receptionBonus),
          money(row.orderCommission),
          money(d.nightShiftAllowance != null ? d.nightShiftAllowance : row.nightShiftAllowance),
          money(d.overtimeAllowance || 0),
          money(d.attendanceBonus != null ? d.attendanceBonus : row.attendanceBonus),
          money(row.penaltyTotal),
          money(d.otherAdjustment != null ? d.otherAdjustment : row.otherAdjustment),
          money(row.netSalaryRm != null ? row.netSalaryRm : row.estimatedSalary),
          wageStatusLabel(row),
          row.adjustReason || "",
          d.formula || "",
        ]
          .map(function (v) {
            return '"' + String(v).replace(/"/g, '""') + '"';
          })
          .join(",")
      );
    });
    var blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "客服工资中心-" + month + ".csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }
  function exportAttendanceCsv() {
    var history = state.attendanceHistory.length ? state.attendanceHistory : buildLocalAttendanceHistory();
    var headers = ["客服", "日期", "上班时间", "下班时间", "工时", "迟到", "早退", "全勤", "状态"];
    var lines = [headers.join(",")];
    history.forEach(function (h) {
      lines.push(
        [
          h.serviceName || h.name || "-",
          h.date || "-",
          h.clockInText || "-",
          h.clockOutText || "-",
          h.workHours != null ? h.workHours : "-",
          h.isLate ? "是" : "否",
          h.isEarlyLeave ? "是" : "否",
          h.fullAttendance ? "是" : "否",
          h.attendanceStatus || "-",
        ]
          .map(function (v) {
            return '"' + String(v).replace(/"/g, '""') + '"';
          })
          .join(",")
      );
    });
    var blob = new Blob(["\ufeff" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "客服打卡-" + (state.attendanceMonth || currentMonth()) + ".csv";
    a.click();
    URL.revokeObjectURL(a.href);
  }
  function buildLocalAttendanceHistory() {
    var history = [];
    state.rows.forEach(function (row) {
      (row.attendanceHistory || []).forEach(function (h) {
        history.push({
          serviceName: row.name || "-",
          date: h.date || "-",
          clockInText: h.clockInText || "-",
          clockOutText: h.clockOutText || "-",
          workHours: h.workHours,
          isLate: h.isLate,
          isEarlyLeave: h.isEarlyLeave,
          fullAttendance: h.fullAttendance,
          attendanceStatus: h.attendanceStatus || "-",
        });
      });
    });
    return history;
  }
  function syncFromHash() {
    var next = panelFromHash();
    normalizeSectionHash();
    if (next && next !== state.openPanel) {
      state.openPanel = next;
      render();
      afterPanelOpen(state.openPanel, { fetchAttendance: true });
    }
  }
  document.addEventListener("click", function (e) {
    var panelBtn = e.target.closest("[data-cs-panel]");
    if (panelBtn) {
      e.preventDefault();
      e.stopPropagation();
      var name = panelBtn.dataset.csPanel || "";
      // Accordion: one open at a time; same panel toggles closed.
      if (state.openPanel === name) {
        state.openPanel = "";
        normalizeSectionHash();
        render();
        return;
      }
      state.openPanel = name;
      normalizeSectionHash();
      render();
      afterPanelOpen(name, { fetchAttendance: true });
      return;
    }
    if (e.target.closest("[data-cs-wage-export]")) {
      exportWageCsv();
      return;
    }
    if (e.target.closest("[data-cs-wage-refresh]")) {
      loadWages(true);
      return;
    }
    if (e.target.closest("[data-cs-attendance-export]")) {
      exportAttendanceCsv();
      return;
    }
    if (e.target.closest("[data-cs-attendance-refresh]")) {
      loadAttendanceHistory(true);
      return;
    }
    var wageCreate = e.target.closest("[data-cs-wage-create]");
    if (wageCreate) {
      var staffId = wageCreate.dataset.csWageCreate;
      var month = state.wageMonth || currentMonth();
      financeApi("create_payroll", {
        staffId: staffId,
        fromAttendance: true,
        periodStart: month + "-01",
        periodEnd: month + "-28",
      })
        .then(function (res) {
          toast(res.message || "工资单已生成", false);
          loadWages(true);
        })
        .catch(function (err) {
          toast(err.message || "生成失败", true);
        });
      return;
    }
    var wageConfirm = e.target.closest("[data-cs-wage-confirm]");
    if (wageConfirm && wageConfirm.dataset.csWageConfirm) {
      financeApi("approve_payroll", { id: wageConfirm.dataset.csWageConfirm })
        .then(function (res) {
          toast(res.message || "已确认工资", false);
          loadWages(true);
        })
        .catch(function (err) {
          toast(err.message || "确认失败", true);
        });
      return;
    }
    var wagePay = e.target.closest("[data-cs-wage-pay]");
    if (wagePay && wagePay.dataset.csWagePay) {
      financeApi("register_payroll_payment", { id: wagePay.dataset.csWagePay, reason: "管理员登记线下付款" })
        .then(function (res) {
          toast(res.message || "已登记付款", false);
          loadWages(true);
        })
        .catch(function (err) {
          toast(err.message || "登记失败", true);
        });
      return;
    }
    var wageAdjust = e.target.closest("[data-cs-wage-adjust]");
    if (wageAdjust) {
      var reason = window.prompt("人工调整原因（必填）");
      if (!reason || !String(reason).trim()) {
        toast("必须填写调整原因", true);
        return;
      }
      var netStr = window.prompt("实发金额（RM，留空则仅记录原因）", "");
      var payload = { id: wageAdjust.dataset.csWageAdjust, reason: String(reason).trim() };
      if (netStr != null && String(netStr).trim() !== "") payload.netSalaryRm = Number(netStr);
      if (!payload.id) {
        toast("请先生成工资单再调整", true);
        return;
      }
      financeApi("adjust_payroll", payload)
        .then(function (res) {
          toast(res.message || "已调整", false);
          loadWages(true);
        })
        .catch(function (err) {
          toast(err.message || "调整失败", true);
        });
      return;
    }
    var attMakeup = e.target.closest("[data-cs-att-makeup]");
    if (attMakeup) {
      var mDate = window.prompt("补卡日期 YYYY-MM-DD", (state.attendanceMonth || currentMonth()) + "-01");
      if (!mDate) return;
      var mReason = window.prompt("补卡原因（必填）");
      if (!mReason || !String(mReason).trim()) {
        toast("补卡必须填写原因", true);
        return;
      }
      api("makeup_punch", {
        serviceId: attMakeup.dataset.csAttMakeup,
        workDate: mDate,
        clockInAt: mDate + "T01:00:00.000Z",
        clockOutAt: mDate + "T10:00:00.000Z",
        reason: String(mReason).trim(),
      })
        .then(function (res) {
          toast(res.message || "补卡成功", false);
          loadAttendanceHistory(true);
        })
        .catch(function (err) {
          toast(err.message || "补卡失败", true);
        });
      return;
    }
    var attLeave = e.target.closest("[data-cs-att-leave]");
    if (attLeave) {
      var lDate = window.prompt("请假日期 YYYY-MM-DD", (state.attendanceMonth || currentMonth()) + "-01");
      if (!lDate) return;
      var lReason = window.prompt("请假原因", "事假");
      api("create_leave", {
        serviceId: attLeave.dataset.csAttLeave,
        leaveDate: lDate,
        reason: lReason || "请假",
        leaveType: "personal",
      })
        .then(function (res) {
          toast(res.message || "请假已登记", false);
          loadAttendanceHistory(true);
        })
        .catch(function (err) {
          toast(err.message || "请假登记失败", true);
        });
      return;
    }
    var attEx = e.target.closest("[data-cs-att-exception]");
    if (attEx) {
      var eDate = window.prompt("异常日期 YYYY-MM-DD", (state.attendanceMonth || currentMonth()) + "-01");
      if (!eDate) return;
      var eReason = window.prompt("异常确认说明（必填）");
      if (!eReason || !String(eReason).trim()) {
        toast("必须填写原因", true);
        return;
      }
      api("confirm_attendance_exception", {
        serviceId: attEx.dataset.csAttException,
        workDate: eDate,
        reason: String(eReason).trim(),
      })
        .then(function (res) {
          toast(res.message || "已确认", false);
        })
        .catch(function (err) {
          toast(err.message || "确认失败", true);
        });
      return;
    }
    if (e.target.closest("[data-service-account-new]")) {
      openEditor(null, false);
      return;
    }
    var view = e.target.closest("[data-service-account-view]");
    if (view) {
      openEditor(find(view.dataset.serviceAccountView), true);
      return;
    }
    var edit = e.target.closest("[data-service-account-edit]");
    if (edit) {
      openEditor(find(edit.dataset.serviceAccountEdit), false);
      return;
    }
    var reset = e.target.closest("[data-service-account-reset]");
    if (reset) {
      resetPassword(reset.dataset.serviceAccountReset);
      return;
    }
    var tog = e.target.closest("[data-service-account-toggle]");
    if (tog) {
      toggle(tog.dataset.serviceAccountToggle, tog.dataset.nextStatus);
      return;
    }
    var del = e.target.closest("[data-service-account-delete]");
    if (del) {
      remove(del.dataset.serviceAccountDelete);
      return;
    }
    if (e.target.closest("[data-service-account-cancel]")) {
      closeEditor();
      return;
    }
    if (e.target.closest("[data-service-account-refresh]")) {
      load();
      return;
    }
  });
  document.addEventListener("change", function (e) {
    if (e.target.matches("[data-cs-attendance-month]")) {
      state.attendanceMonth = String(e.target.value || "").trim();
      loadAttendanceHistory(true);
    }
    if (e.target.matches("[data-cs-wage-month]")) {
      state.wageMonth = String(e.target.value || "").trim();
      loadWages(true);
    }
  });
  document.addEventListener("submit", function (e) {
    if (e.target.matches("[data-service-account-form]")) {
      e.preventDefault();
      submit(e.target);
    }
    if (e.target.matches("[data-cs-commission-form]")) {
      e.preventDefault();
      saveCsCommission(e.target);
    }
  });
  document.addEventListener("click", function (e) {
    if (e.target.closest("[data-cs-commission-reload]")) {
      loadCsCommission();
    }
  });
  function boot() {
    if (!state.attendanceMonth) state.attendanceMonth = currentMonth();
    if (!state.wageMonth) state.wageMonth = currentMonth();
    // Deep-link once from legacy hashes (#service-commission etc.), then normalize.
    var fromHash = panelFromHash();
    state.openPanel = fromHash || "";
    normalizeSectionHash();
    render();
    if (fromHash) afterPanelOpen(fromHash, { fetchAttendance: true });
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
  window.addEventListener("hashchange", syncFromHash);
  document.addEventListener("click", function (e) {
    var btn = e.target.closest('[data-section="service-accounts"], [data-section="service-stats"]');
    if (btn) setTimeout(syncFromHash, 50);
  });
  window.__MCJAdminCsPanel = function (name) {
    setPanel(name, true);
  };
})();
