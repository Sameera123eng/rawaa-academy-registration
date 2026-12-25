(function () {
  'use strict';
  var V = window.RawaaValidation;
  var cfg = window.RAWAA_CONFIG || {};
  var configured = Boolean(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);
  var sb = null;
  if (configured && window.supabase) {
    sb = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
  }
  var TRACK_AR = { children: 'الأطفال', women: 'النساء', teachers: 'المعلمات' };
  var LEVEL_AR = { beginner: 'مبتدئة', some: 'حفظت أجزاء قليلة', intermediate: 'حفظت عدة أجزاء', advanced: 'قاربت الختم', hafizah: 'خاتمة' };
  var TIME_AR = { morning: 'صباحاً', afternoon: 'عصراً', evening: 'مساءً', flexible: 'مرن' };
  var STATUS_AR = { pending: 'قيد المراجعة', accepted: 'مقبولة', waitlist: 'قائمة الانتظار', rejected: 'مرفوضة' };

  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function showError(el, msg) { el.hidden = !msg; el.textContent = msg || ''; }
  function fmtDate(iso) {
    try { return new Date(iso).toLocaleDateString('ar', { year: 'numeric', month: 'long', day: 'numeric' }); }
    catch (e) { return iso || ''; }
  }

  /* ---------- شاشة الإعداد عند غياب الربط ---------- */
  if (!configured) {
    $('#setupBanner').hidden = false;
    $('#registerSubmit').disabled = true;
    $$('#statusForm button[type=submit]').forEach(function (b) { b.disabled = true; });
    $$('[data-circles]').forEach(function (ul) {
      ul.innerHTML = '<li>تظهر الحلقات والمقاعد بعد ربط قاعدة البيانات.</li>';
    });
  }

  /* ---------- الحلقات والمقاعد ---------- */
  var circles = [];
  var acceptedCounts = {};
  function remainingSeats(c) {
    return Math.max(0, c.capacity - (acceptedCounts[c.id] || 0));
  }
  function renderCircles() {
    $$('[data-circles]').forEach(function (ul) {
      var track = ul.getAttribute('data-circles');
      var list = circles.filter(function (c) { return c.track === track; });
      ul.innerHTML = list.length ? list.map(function (c) {
        var left = remainingSeats(c);
        return '<li><strong>' + esc(c.name) + '</strong><br>' + esc(c.schedule || '') +
          '<br><span class="seats' + (left === 0 ? ' full' : '') + '">' +
          (left === 0 ? 'المقاعد ممتلئة — التسجيل لقائمة الانتظار' : 'المقاعد المتبقية: ' + left + ' من ' + c.capacity) +
          '</span></li>';
      }).join('') : '<li>لا توجد حلقات مفتوحة حالياً في هذا المسار.</li>';
    });
    refreshCircleOptions();
  }
  function refreshCircleOptions() {
    var track = $('#registerForm [name=track]').value;
    var sel = $('#registerForm [name=preferredCircle]');
    var current = sel.value;
    sel.innerHTML = '<option value="">بدون تفضيل</option>' + circles
      .filter(function (c) { return !track || c.track === track; })
      .map(function (c) {
        return '<option value="' + c.id + '">' + esc(c.name) + ' — متبقٍ ' + remainingSeats(c) + ' مقعد</option>';
      }).join('');
    sel.value = current;
  }
  function loadCircles() {
    if (!sb) return Promise.resolve();
    return Promise.all([
      sb.from('circles').select('*').eq('is_active', true).order('created_at'),
      sb.rpc('circle_seats')
    ]).then(function (results) {
        if (results[0].error) throw results[0].error;
        circles = results[0].data || [];
        acceptedCounts = {};
        (results[1].data || []).forEach(function (r) { acceptedCounts[r.circle_id] = Number(r.accepted_count); });
        renderCircles();
      })
      .catch(function () {
        $$('[data-circles]').forEach(function (ul) {
          ul.innerHTML = '<li>تعذر تحميل الحلقات الآن؛ حدّثي الصفحة.</li>';
        });
      });
  }

  /* ---------- نموذج التسجيل ---------- */
  $$('[data-choose-track]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var form = $('#registerForm');
      form.track.value = btn.getAttribute('data-choose-track');
      refreshCircleOptions();
      document.getElementById('register').scrollIntoView({ behavior: 'smooth' });
      form.studentName.focus({ preventScroll: true });
    });
  });
  $('#registerForm [name=track]').addEventListener('change', refreshCircleOptions);

  function paintErrors(form, errors) {
    $$('.err', form).forEach(function (el) {
      el.textContent = errors[el.getAttribute('data-err')] || '';
    });
  }
  $('#registerForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var form = ev.target;
    var data = {
      studentName: form.studentName.value, guardianName: form.guardianName.value,
      whatsapp: form.whatsapp.value, age: form.age.value, track: form.track.value,
      level: form.level.value, preferredTime: form.preferredTime.value,
      notes: form.notes.value, consent: form.consent.checked
    };
    var errors = V.validateRegistration(data);
    paintErrors(form, errors);
    showError($('#registerError'), '');
    if (Object.keys(errors).length) return;
    if (!sb) { showError($('#registerError'), 'الموقع غير مربوط بقاعدة البيانات بعد.'); return; }
    var btn = $('#registerSubmit');
    btn.disabled = true; btn.textContent = 'جارٍ إرسال الطلب…';
    sb.rpc('submit_application', {
      p_student_name: data.studentName.trim(),
      p_guardian_name: data.guardianName.trim() || null,
      p_whatsapp: V.normalizePhone(data.whatsapp),
      p_age: Number(data.age),
      p_track: data.track,
      p_level: data.level,
      p_preferred_time: data.preferredTime,
      p_preferred_circle_id: form.preferredCircle.value || null,
      p_notes: data.notes.trim() || null
    }).then(function (res) {
      if (res.error) throw res.error;
      var row = Array.isArray(res.data) ? res.data[0] : res.data;
      form.hidden = true;
      $('#successCode').textContent = row.code;
      $('#registerSuccess').hidden = false;
      $('#registerSuccess').scrollIntoView({ behavior: 'smooth' });
    }).catch(function (err) {
      var msg = 'تعذر إرسال الطلب الآن. تحققي من الاتصال وحاولي مرة أخرى.';
      if (err && /TOO_MANY/.test(err.message || '')) msg = 'أُرسلت طلبات كثيرة من هذا الرقم خلال ساعة؛ حاولي لاحقاً أو تواصلي مع الإدارة.';
      showError($('#registerError'), msg);
    }).then(function () {
      btn.disabled = false; btn.textContent = 'إرسال طلب التسجيل';
    });
  });
  $('#copyCodeBtn').addEventListener('click', function () {
    var code = $('#successCode').textContent;
    if (navigator.clipboard) navigator.clipboard.writeText(code);
    this.textContent = 'تم النسخ ✓';
  });

  /* ---------- متابعة الحالة ---------- */
  $('#statusForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var form = ev.target;
    var errors = V.validateTrack(form.code.value, form.last4.value);
    paintErrors(form, errors);
    showError($('#statusError'), '');
    $('#statusResult').hidden = true;
    if (Object.keys(errors).length) return;
    if (!sb) { showError($('#statusError'), 'الموقع غير مربوط بقاعدة البيانات بعد.'); return; }
    var btn = form.querySelector('button[type=submit]');
    btn.disabled = true;
    sb.rpc('track_application', {
      p_code: form.code.value.trim().toUpperCase(),
      p_phone_last4: form.last4.value.trim()
    }).then(function (res) {
      if (res.error) throw res.error;
      var row = Array.isArray(res.data) ? res.data[0] : res.data;
      if (!row) {
        showError($('#statusError'), 'لم نجد طلباً بهذا الرمز مع آخر أرقام الرقم المدخلة. تحققي منهما.');
        return;
      }
      renderStatus(row);
    }).catch(function () {
      showError($('#statusError'), 'تعذر الاستعلام الآن. تحققي من الاتصال وحاولي مرة أخرى.');
    }).then(function () { btn.disabled = false; });
  });

  function renderStatus(row) {
    var box = $('#statusResult');
    var html = '<div class="status-card">' +
      '<h3>' + esc(row.student_name) + '</h3>' +
      '<p>رمز التسجيل: <strong dir="ltr">' + esc(row.code) + '</strong> — مسار ' + esc(TRACK_AR[row.track] || row.track) + '</p>' +
      '<span class="status-badge st-' + esc(row.status) + '">' + esc(STATUS_AR[row.status] || row.status) + '</span>' +
      '<p class="hint">تاريخ الطلب: ' + esc(fmtDate(row.created_at)) + '</p>';
    if (row.circle_name) html += '<p>الحلقة: <strong>' + esc(row.circle_name) + '</strong></p>';
    if (row.status === 'accepted') {
      html += '<p>مبارك قبولك في أكاديمية رواء. ستتواصل معك الإدارة عبر واتساب بتفاصيل الحلقة والموعد. احتفظي ببطاقة القبول:</p>' +
        '<div class="qr-box"><canvas id="qrCanvas" width="180" height="180"></canvas></div>' +
        '<p class="hint">بطاقة قبول — ' + esc(row.code) + '</p>';
    } else if (row.status === 'pending') {
      html += '<p>طلبك قيد المراجعة لدى الإدارة حسب توفر المقاعد والمعلمات. تابعي هذه الصفحة لاحقاً بنفس الرمز.</p>';
    } else if (row.status === 'waitlist') {
      html += '<p>أنتِ في قائمة الانتظار لامتلاء المقاعد حالياً. عند توفر مقعد ستتواصل معك الإدارة عبر واتساب.</p>';
    } else if (row.status === 'rejected') {
      html += '<p>نعتذر، لم يُقبل طلبك هذه المرة.' +
        (row.decision_reason ? ' السبب: ' + esc(row.decision_reason) : '') +
        ' يمكنك التسجيل مجدداً عند فتح حلقات جديدة.</p>';
    }
    html += '</div>';
    box.innerHTML = html;
    box.hidden = false;
    box.scrollIntoView({ behavior: 'smooth' });
    if (row.status === 'accepted' && window.QRCode) {
      window.QRCode.toCanvas(document.getElementById('qrCanvas'),
        'Rawaa Academy | ' + row.code + ' | ' + row.student_name + ' | accepted',
        { width: 180, margin: 1 }, function () {});
    }
  }

  /* ---------- لوحة الإدارة ---------- */
  var adminUser = null;
  var applications = [];
  var currentDetail = null;

  $('#adminOpenBtn').addEventListener('click', function () {
    $('#adminPanel').hidden = false;
    document.body.style.overflow = 'hidden';
    if (sb) checkAdminSession();
  });
  $('#adminCloseBtn').addEventListener('click', function () {
    $('#adminPanel').hidden = true;
    document.body.style.overflow = '';
  });
  $('#adminLogoutBtn').addEventListener('click', function () {
    if (sb) sb.auth.signOut();
    adminUser = null; applications = [];
    renderAdminAuth();
  });

  function renderAdminAuth() {
    $('#adminLoginForm').hidden = Boolean(adminUser);
    $('#adminDashboard').hidden = !adminUser;
    $('#adminLogoutBtn').hidden = !adminUser;
    $('#adminEmail').textContent = adminUser ? adminUser.email : '';
  }
  function checkAdminSession() {
    sb.auth.getSession().then(function (res) {
      var user = res.data && res.data.session && res.data.session.user;
      if (user) verifyAdmin(user); else { adminUser = null; renderAdminAuth(); }
    });
  }
  function verifyAdmin(user) {
    return sb.from('admins').select('user_id,email').eq('user_id', user.id).maybeSingle()
      .then(function (res) {
        if (res.error || !res.data) {
          adminUser = null; renderAdminAuth();
          showError($('#adminLoginError'), 'هذا الحساب ليس من مشرفات الأكاديمية. راجعي خطوات الإعداد في README.');
          return;
        }
        adminUser = user; renderAdminAuth();
        loadAdminData();
      });
  }
  $('#adminLoginForm').addEventListener('submit', function (ev) {
    ev.preventDefault();
    showError($('#adminLoginError'), '');
    if (!sb) { showError($('#adminLoginError'), 'الموقع غير مربوط بقاعدة البيانات بعد. أكملي الإعداد في README أولاً.'); return; }
    var form = ev.target;
    sb.auth.signInWithPassword({ email: form.email.value.trim(), password: form.password.value })
      .then(function (res) {
        if (res.error) throw res.error;
        form.password.value = '';
        return verifyAdmin(res.data.user);
      })
      .catch(function () {
        showError($('#adminLoginError'), 'تعذر تسجيل الدخول. تحققي من البريد وكلمة المرور.');
      });
  });

  function loadAdminData() {
    showError($('#adminError'), '');
    Promise.all([
      sb.from('applications').select('*').order('created_at', { ascending: false }),
      sb.from('circles').select('*').order('created_at')
    ]).then(function (results) {
      if (results[0].error) throw results[0].error;
      if (results[1].error) throw results[1].error;
      applications = results[0].data || [];
      circles = results[1].data || [];
      acceptedCounts = {};
      applications.forEach(function (a) {
        if (a.status === 'accepted' && a.assigned_circle_id) {
          acceptedCounts[a.assigned_circle_id] = (acceptedCounts[a.assigned_circle_id] || 0) + 1;
        }
      });
      renderCircles(); renderStats(); renderRows(); renderCirclesAdmin();
    }).catch(function () {
      showError($('#adminError'), 'تعذر تحميل بيانات الإدارة. حدّثي الصفحة أو تحققي من صلاحيات حسابك.');
    });
  }
  function renderStats() {
    var counts = { pending: 0, accepted: 0, waitlist: 0, rejected: 0 };
    applications.forEach(function (a) { if (counts[a.status] != null) counts[a.status]++; });
    $('#adminStats').innerHTML =
      '<div class="stat"><b>' + applications.length + '</b>كل الطلبات</div>' +
      '<div class="stat"><b>' + counts.pending + '</b>قيد المراجعة</div>' +
      '<div class="stat"><b>' + counts.accepted + '</b>مقبولة</div>' +
      '<div class="stat"><b>' + counts.waitlist + '</b>قائمة انتظار</div>' +
      '<div class="stat"><b>' + counts.rejected + '</b>مرفوضة</div>';
  }
  function filteredApplications() {
    var q = $('#adminSearch').value.trim().toLowerCase();
    var st = $('#adminStatusFilter').value;
    var tr = $('#adminTrackFilter').value;
    return applications.filter(function (a) {
      if (st && a.status !== st) return false;
      if (tr && a.track !== tr) return false;
      if (q && (a.student_name + ' ' + a.code + ' ' + a.whatsapp).toLowerCase().indexOf(q) === -1) return false;
      return true;
    });
  }
  function renderRows() {
    var list = filteredApplications();
    $('#adminEmpty').hidden = list.length > 0;
    $('#adminRows').innerHTML = list.map(function (a) {
      return '<tr><td dir="ltr">' + esc(a.code) + '</td><td>' + esc(a.student_name) + '</td>' +
        '<td>' + esc(TRACK_AR[a.track] || a.track) + '</td><td>' + esc(a.age) + '</td>' +
        '<td dir="ltr">' + esc(a.whatsapp) + '</td>' +
        '<td><span class="status-badge st-' + esc(a.status) + '">' + esc(STATUS_AR[a.status]) + '</span></td>' +
        '<td>' + esc(fmtDate(a.created_at)) + '</td>' +
        '<td><button class="btn btn-small" type="button" data-detail="' + a.id + '">التفاصيل والقرار</button></td></tr>';
    }).join('');
    $$('#adminRows [data-detail]').forEach(function (btn) {
      btn.addEventListener('click', function () { openDetail(btn.getAttribute('data-detail')); });
    });
  }
  ['adminSearch', 'adminStatusFilter', 'adminTrackFilter'].forEach(function (id) {
    document.getElementById(id).addEventListener('input', renderRows);
  });
  $('#refreshAdminBtn').addEventListener('click', loadAdminData);

  function circleName(id) {
    var c = circles.filter(function (x) { return x.id === id; })[0];
    return c ? c.name : '—';
  }
  function openDetail(id) {
    currentDetail = applications.filter(function (a) { return a.id === id; })[0];
    if (!currentDetail) return;
    var a = currentDetail;
    $('#detailBody').innerHTML = '<dl class="detail-grid">' +
      '<div><dt>رمز التسجيل</dt><dd dir="ltr">' + esc(a.code) + '</dd></div>' +
      '<div><dt>الحالة</dt><dd>' + esc(STATUS_AR[a.status]) + '</dd></div>' +
      '<div><dt>اسم الطالبة</dt><dd>' + esc(a.student_name) + '</dd></div>' +
      '<div><dt>ولي الأمر</dt><dd>' + esc(a.guardian_name || '—') + '</dd></div>' +
      '<div><dt>واتساب</dt><dd dir="ltr">' + esc(a.whatsapp) + '</dd></div>' +
      '<div><dt>العمر</dt><dd>' + esc(a.age) + '</dd></div>' +
      '<div><dt>المسار</dt><dd>' + esc(TRACK_AR[a.track]) + '</dd></div>' +
      '<div><dt>مستوى الحفظ</dt><dd>' + esc(LEVEL_AR[a.memorization_level] || a.memorization_level) + '</dd></div>' +
      '<div><dt>الوقت المفضل</dt><dd>' + esc(TIME_AR[a.preferred_time] || a.preferred_time) + '</dd></div>' +
      '<div><dt>الحلقة المفضلة</dt><dd>' + esc(circleName(a.preferred_circle_id)) + '</dd></div>' +
      '<div><dt>تاريخ الطلب</dt><dd>' + esc(fmtDate(a.created_at)) + '</dd></div>' +
      '<div><dt>ملاحظات</dt><dd>' + esc(a.notes || '—') + '</dd></div></dl>';
    var sel = $('#detailCircle');
    sel.innerHTML = '<option value="">بدون تعيين حلقة</option>' + circles
      .filter(function (c) { return c.track === a.track; })
      .map(function (c) {
        return '<option value="' + c.id + '">' + esc(c.name) + ' — متبقٍ ' + remainingSeats(c) + ' من ' + c.capacity + '</option>';
      }).join('');
    sel.value = a.assigned_circle_id || a.preferred_circle_id || '';
    $('#detailReason').value = a.decision_reason || '';
    showError($('#detailError'), '');
    var wa = $('#detailWhatsapp');
    wa.href = 'https://wa.me/' + a.whatsapp.replace(/\D/g, '') +
      '?text=' + encodeURIComponent('السلام عليكم، معك إدارة أكاديمية رواء بخصوص طلب التسجيل ' + a.code);
    $('#detailModal').hidden = false;
  }
  $('#detailCloseBtn').addEventListener('click', function () { $('#detailModal').hidden = true; });
  $('#detailModal').addEventListener('click', function (ev) {
    if (ev.target === this) this.hidden = true;
  });
  $$('#detailModal [data-decision]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      if (!currentDetail || !sb) return;
      var status = btn.getAttribute('data-decision');
      var circleId = $('#detailCircle').value || null;
      if (status === 'accepted' && circleId) {
        var c = circles.filter(function (x) { return x.id === circleId; })[0];
        var already = currentDetail.status === 'accepted' && currentDetail.assigned_circle_id === circleId;
        if (c && !already && remainingSeats(c) <= 0) {
          showError($('#detailError'), 'مقاعد هذه الحلقة ممتلئة. اختاري حلقة أخرى أو ضعي الطلب في قائمة الانتظار، أو زيدي سعة الحلقة من إدارة الحلقات.');
          return;
        }
      }
      btn.disabled = true;
      sb.from('applications').update({
        status: status,
        assigned_circle_id: circleId,
        decision_reason: $('#detailReason').value.trim() || null,
        decided_at: new Date().toISOString(),
        decided_by: adminUser ? adminUser.id : null
      }).eq('id', currentDetail.id).then(function (res) {
        if (res.error) throw res.error;
        $('#detailModal').hidden = true;
        loadAdminData();
      }).catch(function () {
        showError($('#detailError'), 'تعذر حفظ القرار. تحققي من الاتصال وحاولي مرة أخرى.');
      }).then(function () { btn.disabled = false; });
    });
  });

  function renderCirclesAdmin() {
    $('#circlesAdmin').innerHTML = circles.map(function (c) {
      return '<div class="circle-admin" data-circle="' + c.id + '">' +
        '<h4>' + esc(c.name) + '</h4>' +
        '<span class="hint">مسار ' + esc(TRACK_AR[c.track]) + ' — ' + esc(c.schedule || '') + '</span>' +
        '<span>المقبولة فيها: <strong>' + (acceptedCounts[c.id] || 0) + '</strong> — المتبقي: <strong>' + remainingSeats(c) + '</strong></span>' +
        '<div class="row"><label>السعة<input type="number" min="1" max="200" value="' + c.capacity + '" data-cap></label>' +
        '<label>مفعّلة<input type="checkbox" data-active ' + (c.is_active ? 'checked' : '') + '></label></div>' +
        '<button class="btn btn-small" type="button" data-save-circle>حفظ الحلقة</button></div>';
    }).join('') || '<p class="hint">لا توجد حلقات بعد؛ أضيفيها من SQL Editor أو عدّلي بيانات schema.sql الابتدائية.</p>';
    $$('#circlesAdmin [data-save-circle]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var card = btn.closest('[data-circle]');
        var id = card.getAttribute('data-circle');
        btn.disabled = true;
        sb.from('circles').update({
          capacity: Number(card.querySelector('[data-cap]').value),
          is_active: card.querySelector('[data-active]').checked
        }).eq('id', id).then(function (res) {
          if (res.error) throw res.error;
          loadAdminData();
        }).catch(function () {
          showError($('#adminError'), 'تعذر حفظ الحلقة.');
          btn.disabled = false;
        });
      });
    });
  }

  $('#exportCsvBtn').addEventListener('click', function () {
    var rows = [['code','student_name','guardian_name','whatsapp','age','track','level','preferred_time','status','circle','created_at']];
    filteredApplications().forEach(function (a) {
      rows.push([a.code, a.student_name, a.guardian_name || '', a.whatsapp, a.age,
        TRACK_AR[a.track], LEVEL_AR[a.memorization_level], TIME_AR[a.preferred_time],
        STATUS_AR[a.status], circleName(a.assigned_circle_id || a.preferred_circle_id), a.created_at]);
    });
    var csv = '﻿' + rows.map(function (r) {
      return r.map(function (v) { return '"' + String(v).replace(/"/g, '""') + '"'; }).join(',');
    }).join('\n');
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'rawaa-applications.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  });

  /* ---------- حركة الخلفية 3D والظهور ---------- */
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) { if (e.isIntersecting) e.target.classList.add('visible'); });
  }, { threshold: 0.12 });
  $$('.reveal').forEach(function (el) { io.observe(el); });

  if (!reduced) {
    var far = $('.layer-geo.far'), near = $('.layer-geo.near'), arch = $('.arch');
    var tx = 0, ty = 0, cx = 0, cy = 0;
    window.addEventListener('pointermove', function (ev) {
      tx = (ev.clientX / window.innerWidth - 0.5) * 2;
      ty = (ev.clientY / window.innerHeight - 0.5) * 2;
    }, { passive: true });
    (function loop() {
      cx += (tx - cx) * 0.045; cy += (ty - cy) * 0.045;
      var sy = window.scrollY;
      far.style.transform = 'translate3d(' + cx * -14 + 'px,' + (cy * -10 + sy * 0.04) + 'px,0)';
      near.style.transform = 'translate3d(' + cx * -30 + 'px,' + (cy * -20 + sy * 0.09) + 'px,0)';
      if (arch) arch.style.transform = 'rotateY(' + cx * -7 + 'deg) rotateX(' + cy * 5 + 'deg)';
      requestAnimationFrame(loop);
    })();
    $$('.tilt').forEach(function (card) {
      card.addEventListener('pointermove', function (ev) {
        var r = card.getBoundingClientRect();
        var x = (ev.clientX - r.left) / r.width - 0.5;
        var y = (ev.clientY - r.top) / r.height - 0.5;
        card.style.transform = 'rotateY(' + x * -8 + 'deg) rotateX(' + y * 8 + 'deg) translateY(-4px)';
      });
      card.addEventListener('pointerleave', function () { card.style.transform = ''; });
    });
    var canvas = $('#particles'), ctx = canvas.getContext('2d'), parts = [];
    function resize() {
      canvas.width = window.innerWidth; canvas.height = window.innerHeight;
    }
    resize(); window.addEventListener('resize', resize);
    var count = Math.min(70, Math.floor(window.innerWidth / 18));
    for (var i = 0; i < count; i++) {
      parts.push({ x: Math.random(), y: Math.random(), r: 0.8 + Math.random() * 2.2,
        s: 0.00025 + Math.random() * 0.0007, o: 0.25 + Math.random() * 0.65 });
    }
    (function draw() {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      parts.forEach(function (p) {
        p.y -= p.s; if (p.y < -0.02) { p.y = 1.02; p.x = Math.random(); }
        ctx.beginPath();
        ctx.arc(p.x * canvas.width + cx * 18 * p.r, p.y * canvas.height, p.r, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(246,212,136,' + p.o + ')';
        ctx.fill();
      });
      requestAnimationFrame(draw);
    })();
  } else {
    $$('.reveal').forEach(function (el) { el.classList.add('visible'); });
  }

  loadCircles();
})();
