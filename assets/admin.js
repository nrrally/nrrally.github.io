/* Northern Regions Rally — admin.
   Admins sign in with Google. The results data lives in a private Cloud Firestore database; edits are kept in
   the browser until you publish, then saved in one step together with a refreshed public copy that the
   website reads, and a history entry that can be undone. Demo mode edits a copy and never saves.
   See docs/architecture.md. */
(function () {
  'use strict';
  var E = window.NREngine;
  var AI = window.NRAIImport;
  var MI = window.NRMembershipIdentifiers;
  var ROOT = document.getElementById('admin');
  var ADMIN_ASSET_QUERY = document.currentScript ? new URL(document.currentScript.src, document.baseURI).search : '';
  var V2_HOST_CONTRACT = 'nrrally-v2-host-32';
  var SITE = 'data/site.json', PEOPLE = 'data/people.json', MEMBERSHIP_NUMBERS = 'data/membership-numbers.json',
    PREPARATION = 'data/v2-preparation.json';
  function seasonPath(y) { return 'data/seasons/' + y + '/season.json'; }
  function roundPath(y, id) { return 'data/seasons/' + y + '/rounds/' + id + '.json'; }
  function photoPath(id) { return 'data/people/' + id + '.jpg'; }

  /* ------------------------------------------------------------------ utils */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function norm(obj) { return E.prettyJson(obj) + '\n'; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function debounce(fn, ms) { var t; return function () { clearTimeout(t); t = setTimeout(fn, ms); }; }
  function lines(t) { return String(t || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean); }
  function words(t) { return String(t || '').split(/[,;\s]+/).map(function (s) { return s.trim(); }).filter(Boolean); }
  function nums(t) { return words(t).map(Number).filter(function (n) { return !isNaN(n); }); }
  function uniqueId(base, taken) { base = base || 'item'; var id = base, n = 2; while (taken[id]) id = base + '-' + (n++); return id; }
  function numOrNull(v) { v = String(v == null ? '' : v).trim(); return v === '' || isNaN(+v) ? null : +v; }
  function strOrNull(v) { v = String(v == null ? '' : v).trim(); return v === '' ? null : v; }
  function safeUrl(u) { u = String(u || '').trim(); return /^(https?:|mailto:)/i.test(u) || /^[\w./-]+$/.test(u) ? u : ''; }
  function when(iso) {
    var d = new Date(iso); if (isNaN(d)) return '';
    var s = (Date.now() - d) / 1000;
    if (s < 90) return 'just now'; if (s < 3600) return Math.round(s / 60) + ' min ago'; if (s < 86400) return Math.round(s / 3600) + ' h ago';
    return d.toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' }) + ' ' + d.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' });
  }
  function fileToB64(file) {
    return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(String(r.result).replace(/^data:[^,]*,/, '')); }; r.onerror = function () { rej(new Error('Could not read ' + file.name)); }; r.readAsDataURL(file); });
  }
  function imageToJpegB64(file, max) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight)), w = Math.round(img.naturalWidth * s), h = Math.round(img.naturalHeight * s);
        var c = document.createElement('canvas'); c.width = w; c.height = h;
        var ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h);
        URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', 0.86).replace(/^data:[^,]*,/, ''));
      };
      img.onerror = function () { URL.revokeObjectURL(url); rej(new Error('That file is not an image the browser can read.')); };
      img.src = url;
    });
  }
  function download(name, text) {
    var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  /* ------------------------------------------------------------------ state: the working copy of /data */
  function newState() { return { mode: null, user: null, docs: {}, bins: {}, meta: {}, rev: null, admins: null, empty: false, photoCache: {}, dropPublic: [], year: null, open: {}, imp: null, history: null, lastCommit: null, rsClassOrderDrafts: {}, finalityDrafts: {}, rsTimingDrafts: {}, nrTimingDrafts: {}, nrStageInputs: {}, rsLinkDrafts: {}, timingReasons: [], timingReasonDrafts: {}, v2Revision: null, v2Resume: null, v2ProfileGuard: false, v2PhotoGuard: false, v2SiteGuard: false, preparationHandoff: null }; }
  var A = newState(), sessionVersion = 0;
  function clearSession() {
    sessionVersion++; A = newState();
    var frame = document.getElementById('adminV2Frame'); if (frame) frame.remove();
    delete window.NRV2AdminHost;
  }
  function checkSession(version, user) {
    var current = AUTH && AUTH.user();
    if (version !== sessionVersion || !current || !user || current.email !== user.email) throw new Error('The admin session changed. Sign in again.');
  }
  function getDoc(p) { var d = A.docs[p]; return d && !d.deleted ? d.obj : null; }
  function putDoc(p, obj) { var d = A.docs[p]; if (d) { d.obj = obj; d.deleted = false; } else A.docs[p] = { orig: null, obj: obj, deleted: false }; }
  function dropDoc(p) { if (A.docs[p]) A.docs[p].deleted = true; }
  function site() { return getDoc(SITE); }
  function peopleDoc() { var p = getDoc(PEOPLE); if (!p) { p = { people: [] }; putDoc(PEOPLE, p); } if (!p.people) p.people = []; return p; }
  function season(y) { return getDoc(seasonPath(y == null ? A.year : y)); }
  function rawRound(id, y) { return getDoc(roundPath(y == null ? A.year : y, id)); }
  function years() { return ((site() && site().seasons) || []).map(function (s) { return +s.year; }).sort(function (a, b) { return b - a; }); }
  function calRound(id, y) { var s = season(y); return s ? (s.rounds || []).filter(function (r) { return r.id === id; })[0] : null; }
  function roundNo(id, y) { var s = season(y); var i = s ? (s.rounds || []).map(function (r) { return r.id; }).indexOf(id) : -1; return i + 1; }
  function eventById(id, y) { var s = season(y); return s ? (s.events || []).filter(function (e) { return e.id === id; })[0] : null; }
  function model(y) {
    y = y == null ? A.year : y;
    var s = season(y); if (!s) return null;
    if (!AI || typeof AI.nrRulesReviewRequired !== 'function')
      throw new Error('The NR rules-review tools are missing or out of date. Reload the admin and all of its assets.');
    var rounds = {}; (s.rounds || []).forEach(function (r) {
      var raw = rawRound(r.id, y); if (raw && r.results) rounds[r.id] = raw;
    });
    return E.buildSeason({ season: s, rounds: rounds, people: peopleDoc(),
      nrPointsUnconfigured: AI.nrRulesReviewRequired(s) });
  }
  function changes() {
    var out = [];
    Object.keys(A.docs).sort().forEach(function (p) {
      var d = A.docs[p];
      if (d.deleted) { if (d.orig != null) out.push({ path: p, kind: 'delete', before: d.orig }); return; }
      var t = norm(d.obj);
      if (d.orig == null) out.push({ path: p, kind: 'add', text: t, before: '' });
      else if (t !== d.orig) out.push({ path: p, kind: 'update', text: t, before: d.orig });
    });
    Object.keys(A.bins).sort().forEach(function (p) {
      var b = A.bins[p];
      out.push(b.deleted ? { path: p, kind: 'delete', binary: true } : { path: p, kind: 'update', b64: b.b64, binary: true });
    });
    return out;
  }
  function workingDocs() {
    var docs = {};
    Object.keys(A.docs).forEach(function (p) { if (!A.docs[p].deleted) docs[p] = A.docs[p].obj; });
    return docs;
  }
  function timingHistoryMessage() { return A.timingReasons.length ? 'Reviewed: ' + A.timingReasons.join('; ') : ''; }
  function preparationSeason(prep, id) {
    return AI.preparationScope(prep, { seasonId: id }, workingDocs());
  }
  function recordTimingReason(reason) {
    if (typeof reason !== 'string' || !reason.trim() || reason.length > 150 || /[\u0000-\u001f\u007f]/.test(reason))
      throw new Error('Record a concise reason for this timing change before reviewing it.');
    var next = 'Reviewed: ' + A.timingReasons.concat([reason.trim()]).join('; ');
    if (next.length > 200) throw new Error('These History reasons exceed 200 characters. Publish or discard the existing reviewed batch first.');
    A.timingReasons.push(reason.trim()); A.pubMsg = null;
  }
  var openingV2;
  function openV2() {
    if (!openingV2) openingV2 = openV2Workspace().finally(function () { openingV2 = null; });
    return openingV2;
  }
  async function openV2Workspace() {
    if (A.mode !== 'live') throw new Error('Open v2 from the signed-in live admin, not simulation.');
    if (document.getElementById('adminV2Frame')) return;
    if (pendingTiming()) throw new Error('Review or discard the pending timing draft before opening v2. It has not been changed.');
    var resume = changes().length > 0;
    if (resume && (!A.v2Resume || A.v2Resume !== norm({ revision: A.v2Revision, documents: workingDocs(), bins: A.bins })))
      throw new Error('Publish or discard existing admin edits before opening v2. They have not been changed.');
    var version = sessionVersion, user = A.user;
    var before = revOf(await fs('GET', '/config/revision', null, { allow404: true }));
    checkSession(version, user);
    if (resume && A.v2Resume !== norm({ revision: A.v2Revision, documents: workingDocs(), bins: A.bins }))
      throw new Error('The staged admin edits changed while v2 was opening. Review them before continuing.');
    if (!resume) await liveLoad(version, user);
    if ((!before || !A.rev || before.updateTime !== A.rev.updateTime) &&
        !(A.empty && !before && !A.rev))
      throw new Error(resume ? 'The database changed since these v2 changes were reviewed. Preserve your edits and reload before reviewing them again.' :
        'The database changed while v2 was opening. Open it again to read a consistent working copy.');
    requireEntryContract();
    if (!resume) A.v2Revision = A.rev ? A.rev.n : 0;
    A.v2Resume = null;
    var frame = document.createElement('iframe');
    frame.id = 'adminV2Frame'; frame.title = 'NRRally v2 administration';
    frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:10000';
    function read() {
      checkSession(version, user);
      if (A.mode !== 'live' || document.getElementById('adminV2Frame') !== frame)
        throw new Error('This v2 workspace is no longer attached to the signed-in admin.');
      return { revision: A.v2Revision, actor: A.user.email, selectedYear: A.year, documents: clone(workingDocs()) };
    }
    var reviewInProgress = false, outcomeUncertain = false;
    function checkReview(contract, revision) {
      if (contract !== V2_HOST_CONTRACT) throw new Error('The workspace and admin versions do not match. Reload the admin.');
      var source = read();
      if (revision !== undefined && revision !== source.revision)
        throw new Error('The working copy changed. Return to the review and check the updated changes.');
      if (reviewInProgress) throw new Error('Wait for the current save to finish.');
      return source;
    }
    window.NRV2AdminHost = {
      contract: V2_HOST_CONTRACT,
      read: function (contract) {
        if (contract !== V2_HOST_CONTRACT)
          throw new Error('The v2 workspace and admin versions do not match. Close old admin tabs and reload.');
        return read();
      },
      needsSetup: function (contract) {
        checkReview(contract);
        return A.empty;
      },
      stage: function (input, contract) {
        if (contract !== V2_HOST_CONTRACT)
          throw new Error('The v2 workspace and admin versions do not match. Close old admin tabs and reload.');
        var current = read();
        if (reviewInProgress || outcomeUncertain) throw new Error('Resolve the publication outcome before staging more changes.');
        if (input.source.revision !== current.revision || norm(input.source.documents) !== norm(current.documents))
          throw new Error('The admin working copy changed. Refresh and review this edit again.');
        var seasonCreate = input.category === 'season-create', worksheetConvert = input.category === 'worksheet-convert';
        var simpleScoring = input.category === 'simple-scoring', classAssignments = input.category === 'class-assignments';
        var calendarWorksheet = input.category === 'calendar-worksheet', calendarUpdate = input.category === 'calendar-update';
        var classificationUpdate = input.category === 'classification-update';
        var personCreate = input.category === 'person-create';
        var personNumbers = input.category === 'person-numbers';
        var personIdentity = input.category === 'person-identity';
        var personPhoto = input.category === 'person-photo';
        var finalityConfirmation = input.category === 'finality-confirm';
        var activeRallyUpdate = input.category === 'active-rally-update';
        var siteBasics = input.category === 'site-basics';
        var siteLink = input.category === 'site-link';
        var seasonCreatePath = seasonCreate && input.seasonCreate && seasonPath(input.seasonCreate.year);
        var worksheetSpec = worksheetConvert && input.worksheetConversion;
        var worksheet = worksheetSpec && (current.documents[PREPARATION] && current.documents[PREPARATION].worksheets || [])
          .filter(function (item) { return item.programmeId === worksheetSpec.programmeId; })[0];
        var worksheetRoundPath = worksheet && worksheet.mode === 'nr' && roundPath(worksheet.year, worksheet.targetId);
        if (!input.documents || !Array.isArray(input.changedPaths) || !input.changedPaths.length && !personPhoto ||
          Object.keys(current.documents).some(function (path) { return !Object.prototype.hasOwnProperty.call(input.documents, path); }) ||
          Object.keys(input.documents).some(function (path) {
            return !Object.prototype.hasOwnProperty.call(current.documents, path) && path !== PREPARATION &&
              !(personNumbers && path === MEMBERSHIP_NUMBERS) &&
              path !== seasonCreatePath && path !== worksheetRoundPath;
          }))
          throw new Error('V2 cannot replace or remove working documents.');
        var changed = Object.keys(input.documents).filter(function (path) {
          return !Object.prototype.hasOwnProperty.call(current.documents, path) ||
            norm(input.documents[path]) !== norm(current.documents[path]);
        });
        var sportsYears = [], reconciliation = input.category === 'adjustment-reconcile';
        var reanchor = input.category === 'adjustment-reanchor';
        var sourceRetention = input.category === 'manual-source-retain' || !!input.manualSourceRetention;
        if (input.manualSourceRetention && input.category !== 'manual-source-retain' && !reanchor)
          throw new Error('Retain manual observations only through the reviewed detach action.');
        if (!sourceRetention && norm((current.documents[PREPARATION] || {}).manualSourceArchive || []) !==
          norm((input.documents[PREPARATION] || {}).manualSourceArchive || []))
          throw new Error('Original manual source archives cannot be changed by an ordinary edit.');
        var adjustment = input.category === 'adjustment' || reconciliation || reanchor;
        if (input.category !== undefined && !adjustment && !sourceRetention && !seasonCreate && !worksheetConvert && !simpleScoring && !classAssignments && !calendarWorksheet && !calendarUpdate && !classificationUpdate && !personCreate && !personNumbers && !personIdentity && !personPhoto && !finalityConfirmation && !activeRallyUpdate && !siteBasics && !siteLink)
          throw new Error('Unsupported v2 change category.');
        if (changed.sort().join('\n') !== input.changedPaths.slice().sort().join('\n') ||
          changed.some(function (path) {
            if ((seasonCreate || activeRallyUpdate || siteBasics || siteLink) && path === SITE) return false;
            if (path === PREPARATION || path === PEOPLE || personNumbers && path === MEMBERSHIP_NUMBERS) return false;
            var match = /^data\/seasons\/(\d{4})\/(?:season|rounds\/[^/]+)\.json$/.exec(path);
            if (!match || +match[1] < 2026) return true;
            sportsYears.push(match[1]);
            return false;
          }) || new Set(sportsYears).size > 1 ||
          changed.indexOf(PEOPLE) >= 0 && changed.length !== 1 ||
          activeRallyUpdate && (changed.length !== 1 || changed[0] !== SITE) ||
          siteBasics && (changed.length !== 1 || changed[0] !== SITE) ||
          siteLink && (changed.length !== 1 || changed[0] !== SITE) ||
          personPhoto && (changed.length > 1 || changed.length && changed[0] !== PEOPLE) ||
          personNumbers && (changed.length !== 1 || changed[0] !== MEMBERSHIP_NUMBERS) ||
          changed.indexOf(PREPARATION) >= 0 && changed.length !== 1 && !adjustment && !sourceRetention && !simpleScoring && !classAssignments && !calendarWorksheet && !classificationUpdate ||
          adjustment && (changed.indexOf(PREPARATION) < 0 || changed.indexOf(PEOPLE) >= 0) ||
          reconciliation && changed.length !== 1 ||
          seasonCreate && (changed.length !== 2 || changed.indexOf(SITE) < 0 || changed.indexOf(seasonCreatePath) < 0))
          throw new Error('This v2 change includes unsupported working documents.');
        if (seasonCreate) {
          var spec = input.seasonCreate;
          if (!spec || Object.keys(spec).sort().join(',') !== 'from,makeCurrent,year')
            throw new Error('Review the empty season settings.');
          var expected = AI.createEmptySeason(current.documents, spec.year, spec.from, spec.makeCurrent);
          if (norm(input.documents[SITE]) !== norm(expected.site) ||
              norm(input.documents[seasonCreatePath]) !== norm(expected.season))
            throw new Error('The new season does not match the reviewed empty calendar.');
        }
        if (worksheetConvert) {
          if (!worksheetSpec || Object.keys(worksheetSpec).join(',') !== 'programmeId' ||
              typeof worksheetSpec.programmeId !== 'string')
            throw new Error('Review the saved worksheet before creating a classification.');
          var conversion = AI.materializePreparationWorksheet(current.documents, worksheetSpec.programmeId);
          if (norm(changed) !== norm(conversion.changedPaths.slice().sort()) ||
              changed.some(function (path) { return norm(input.documents[path]) !== norm(conversion.documents[path]); }))
            throw new Error('The classification does not match the reviewed worksheet.');
        }
        if (calendarWorksheet) {
          var calendarSpec = input.calendarWorksheet;
          if (!calendarSpec || Object.keys(calendarSpec).sort().join(',') !== 'championship,programmeId' ||
              typeof calendarSpec.programmeId !== 'string')
            throw new Error('Review the planned rally and worksheet.');
          var calendarChange = AI.createPreparationCalendarWorksheet(current.documents,
            calendarSpec.programmeId, calendarSpec.championship);
          if (norm(changed) !== norm(calendarChange.changedPaths.slice().sort()) ||
              changed.some(function (path) { return norm(input.documents[path]) !== norm(calendarChange.documents[path]); }))
            throw new Error('The calendar changes do not match the reviewed plan.');
        }
        if (calendarUpdate) {
          var updateSpec = input.calendarUpdate;
          if (!updateSpec || Object.keys(updateSpec).sort().join(',') !== 'eventId,patch,seasonId')
            throw new Error('Review the rally calendar details.');
          var calendarEdit = AI.updateWorkingCalendarEvent(current.documents,
            updateSpec.seasonId, updateSpec.eventId, updateSpec.patch);
          if (norm(changed) !== norm(calendarEdit.changedPaths.slice().sort()) ||
              changed.some(function (path) { return norm(input.documents[path]) !== norm(calendarEdit.documents[path]); }))
            throw new Error('The calendar changes do not match the reviewed details.');
        }
        if (classificationUpdate) {
          if (!input.classificationUpdate || input.classificationUpdate.reason !== input.reason)
            throw new Error('Review the correction and its History reason together.');
          var classificationEdit = AI.updateWorkingClassification(current.documents, input.classificationUpdate);
          if (norm(changed) !== norm(classificationEdit.changedPaths.slice().sort()) ||
              changed.some(function (path) { return norm(input.documents[path]) !== norm(classificationEdit.documents[path]); }))
            throw new Error('The classification changes do not match the reviewed correction.');
        }
        if (simpleScoring) {
          var scoringSpec = input.simpleScoring;
          if (!scoringSpec || Object.keys(scoringSpec).sort().join(',') !== 'policyId,seasonId' ||
              typeof scoringSpec.seasonId !== 'string' || typeof scoringSpec.policyId !== 'string')
            throw new Error('Review the saved points and car classes before applying them.');
          var scoringChange = AI.applyPreparationSimpleScoring(current.documents, scoringSpec.seasonId, scoringSpec.policyId);
          if (norm(changed) !== norm(scoringChange.changedPaths.slice().sort()) ||
              changed.some(function (path) { return norm(input.documents[path]) !== norm(scoringChange.documents[path]); }))
            throw new Error('The scoring changes do not match the reviewed points and class drafts.');
        }
        if (classAssignments) {
          var classSpec = input.classAssignments;
          if (!classSpec || Object.keys(classSpec).join(',') !== 'seasonId' || typeof classSpec.seasonId !== 'string')
            throw new Error('Review the saved car classes before applying them.');
          var classChange = AI.applyPreparationClasses(current.documents, classSpec.seasonId);
          if (norm(changed) !== norm(classChange.changedPaths.slice().sort()) ||
              changed.some(function (path) { return norm(input.documents[path]) !== norm(classChange.documents[path]); }))
            throw new Error('The class changes do not match the reviewed drafts.');
        }
        if (sourceRetention) {
          var retentionSpec = input.manualSourceRetention;
          if (!retentionSpec || retentionSpec.actor !== current.actor || retentionSpec.reason !== input.reason.trim() ||
            !sportsYears.length || sportsYears.some(function (year) { return +year !== retentionSpec.year; }))
            throw new Error('Review the retained manual source and attribution together.');
          var retainedPrep = AI.retainWorkingManualSource(current.documents, retentionSpec);
          var suppliedArchive = input.documents[PREPARATION] && input.documents[PREPARATION].manualSourceArchive;
          if (norm(suppliedArchive) !== norm(retainedPrep.manualSourceArchive))
            throw new Error('The retained observations do not match the current manual link.');
          var retainedPath = seasonPath(retentionSpec.year);
          var retainedBefore = current.documents[retainedPath].rallyesport.results.filter(function (result) {
            return result.id === retentionSpec.resultId;
          })[0];
          var retainedAfter = input.documents[retainedPath].rallyesport.results.filter(function (result) {
            return result.id === retentionSpec.resultId;
          })[0];
          var expectedDetached = clone(retainedBefore);
          delete expectedDetached.manualTimingLink; delete expectedDetached.timingKeys; delete expectedDetached.nrRoundId;
          delete expectedDetached.finalityReview; delete expectedDetached.currentFinalityReview; delete expectedDetached.classOrderReview;
          expectedDetached.stages.forEach(function (stage) { delete stage.nrStage; });
          var expectedSeason = clone(current.documents[retainedPath]);
          expectedSeason.rallyesport.results = expectedSeason.rallyesport.results.map(function (result) {
            return result.id === retentionSpec.resultId ? expectedDetached : result;
          });
          if (changed.length !== 2 || changed.indexOf(retainedPath) < 0 || changed.indexOf(PREPARATION) < 0 ||
            !retainedAfter || norm(retainedAfter) !== norm(expectedDetached) ||
            norm(input.documents[retainedPath]) !== norm(expectedSeason))
            throw new Error('Detaching must keep the displayed classification and timing.');
          if (!adjustment) {
            var expectedPrep = clone(retainedPrep), suppliedPrep = clone(input.documents[PREPARATION]);
            if (norm(expectedPrep) !== norm(suppliedPrep))
              throw new Error('Retaining manual observations cannot change other preparation.');
          }
        }
        if (adjustment) {
          if (typeof input.reason !== 'string' || !input.reason.trim())
            throw new Error('Record a reason for this adjustment review.');
          var beforePrep = clone(current.documents[PREPARATION] || { version: 1, events: [], programmes: [], entries: [] });
          var afterPrep = clone(input.documents[PREPARATION]);
          var oldAdjustments = beforePrep.adjustments || [], newAdjustments = afterPrep.adjustments || [];
          var oldArchive = beforePrep.adjustmentArchive || [], newArchive = afterPrep.adjustmentArchive || [];
          delete beforePrep.adjustments; delete afterPrep.adjustments;
          delete beforePrep.adjustmentArchive; delete afterPrep.adjustmentArchive;
          if (sourceRetention) {
            beforePrep.manualSourceArchive = retainedPrep.manualSourceArchive;
          }
          if (norm(beforePrep) !== norm(afterPrep)) throw new Error('An adjustment cannot change other private preparation.');
          function adjustmentKey(item) { return JSON.stringify([item.year, item.mode, item.resultId, item.car]); }
          var oldByKey = new Map(oldAdjustments.map(function (item) { return [adjustmentKey(item), item]; }));
          var newByKey = new Map(newAdjustments.map(function (item) { return [adjustmentKey(item), item]; }));
          var keys = new Set(Array.from(oldByKey.keys()).concat(Array.from(newByKey.keys())));
          var modified = Array.from(keys).filter(function (key) { return norm(oldByKey.get(key)) !== norm(newByKey.get(key)); });
          var key = modified[0], archived = newArchive[newArchive.length - 1];
          var validReanchor = reanchor && modified.length > 0 && sportsYears.length > 0 &&
            norm(oldArchive) === norm(newArchive) && modified.every(function (itemKey) {
              var oldRecord = oldByKey.get(itemKey), newRecord = newByKey.get(itemKey);
              return oldRecord && newRecord && sportsYears.every(function (year) { return +year === newRecord.year; }) &&
                ['year', 'mode', 'resultId', 'car', 'driver', 'codriver', 'aggregate', 'adjustments'].every(function (field) {
                  return norm(oldRecord[field]) === norm(newRecord[field]);
                });
            }) && modified.every(function (itemKey) {
              var record = newByKey.get(itemKey), first = newByKey.get(modified[0]);
              return record.year === first.year && record.mode === first.mode && record.resultId === first.resultId;
            });
          if (reanchor ? !validReanchor : modified.length !== 1 || (reconciliation ? !oldByKey.has(key) || newByKey.has(key) ||
              newArchive.length !== oldArchive.length + 1 ||
              norm(newArchive.slice(0, -1)) !== norm(oldArchive) || !archived ||
              norm(archived.record) !== norm(oldByKey.get(key)) ||
              archived.actor !== current.actor || archived.reason !== input.reason.trim() :
              !newByKey.has(key) || norm(oldArchive) !== norm(newArchive) ||
              sportsYears.some(function (year) { return +year !== newByKey.get(key).year; })))
            throw new Error('Review exactly one adjustment record in its own season.');
        }
        if (finalityConfirmation) {
          var finalitySpec = input.finalityConfirmation;
          if (!finalitySpec || Object.keys(finalitySpec).sort().join(',') !== 'mode,note,resultId,year')
            throw new Error('Review the exact classification before confirming finality.');
          var finalityChange = AI.confirmWorkingFinality(current.documents, finalitySpec.year,
            finalitySpec.mode, finalitySpec.resultId, finalitySpec.note);
          if (norm(changed) !== norm(finalityChange.changedPaths.slice().sort()) ||
              changed.some(function (path) { return norm(input.documents[path]) !== norm(finalityChange.documents[path]); }))
            throw new Error('The classification finality does not match the reviewed confirmation.');
        }
        if (activeRallyUpdate) {
          var rallySpec = input.activeRallyUpdate;
          if (!rallySpec || Object.keys(rallySpec).sort().join(',') !== 'enabled,name,url')
            throw new Error('Review the active-rally notice.');
          var rallyChange = AI.updateWorkingActiveRally(current.documents, rallySpec.enabled, rallySpec.name, rallySpec.url);
          if (norm(changed) !== norm(rallyChange.changedPaths.slice().sort()) ||
              norm(input.documents[SITE]) !== norm(rallyChange.documents[SITE]))
            throw new Error('The active-rally notice does not match the reviewed change.');
        }
        if (siteBasics) {
          var basicsChange = AI.updateWorkingSiteBasics(current.documents, input.siteBasics);
          if (norm(changed) !== norm(basicsChange.changedPaths.slice().sort()) ||
              norm(input.documents[SITE]) !== norm(basicsChange.documents[SITE]))
            throw new Error('The site text does not match the reviewed change.');
        }
        if (siteLink) {
          var linkSpec = input.siteLink;
          if (!linkSpec || Object.keys(linkSpec).sort().join(',') !== 'index,kind,patch')
            throw new Error('Review the site link details.');
          var linkChange = AI.updateWorkingSiteLink(current.documents, linkSpec.kind, linkSpec.index, linkSpec.patch);
          if (norm(changed) !== norm(linkChange.changedPaths.slice().sort()) ||
              norm(input.documents[SITE]) !== norm(linkChange.documents[SITE]))
            throw new Error('The site link does not match the reviewed change.');
        }
        var photoChange;
        if (personPhoto) {
          var photoSpec = input.personPhoto;
          if (!photoSpec || Object.keys(photoSpec).sort().join(',') !== 'b64,personId')
            throw new Error('Review the competitor photo.');
          photoChange = AI.updateWorkingPersonPhoto(current.documents, photoSpec.personId, photoSpec.b64);
          if (norm(changed) !== norm(photoChange.changedPaths.slice().sort()) ||
              norm(input.documents[PEOPLE]) !== norm(photoChange.documents[PEOPLE]))
            throw new Error('The competitor photo does not match the reviewed change.');
        } else if (personNumbers) {
          var numbersSpec = input.personNumbers;
          if (!numbersSpec || Object.keys(numbersSpec).sort().join(',') !== 'msaNumber,personId,rsNumbers')
            throw new Error('Review the private competitor numbers.');
          var expectedNumbers = MI.updateNumbers(current.documents[MEMBERSHIP_NUMBERS], current.documents[PEOPLE],
            numbersSpec.personId, numbersSpec.msaNumber, numbersSpec.rsNumbers);
          if (!expectedNumbers || norm(input.documents[MEMBERSHIP_NUMBERS]) !== norm(expectedNumbers))
            throw new Error('The private competitor numbers do not match the reviewed change.');
        } else if (personIdentity) {
          var identitySpec = input.personIdentity;
          if (!identitySpec || Object.keys(identitySpec).sort().join(',') !== 'aliases,name,personId')
            throw new Error('Review the competitor name and alternate spellings.');
          var identityChange = AI.updateWorkingPersonIdentity(current.documents,
            identitySpec.personId, identitySpec.name, identitySpec.aliases);
          if (norm(changed) !== norm(identityChange.changedPaths.slice().sort()) ||
              norm(input.documents[PEOPLE]) !== norm(identityChange.documents[PEOPLE]))
            throw new Error('The competitor identity does not match the reviewed change.');
        } else if (personCreate) {
          var personSpec = input.personCreate;
          if (!personSpec || Object.keys(personSpec).sort().join(',') !== 'bio,name')
            throw new Error('Review the new competitor profile.');
          var personChange = AI.createWorkingPerson(current.documents, personSpec.name, personSpec.bio);
          if (norm(changed) !== norm(personChange.changedPaths.slice().sort()) ||
              norm(input.documents[PEOPLE]) !== norm(personChange.documents[PEOPLE]))
            throw new Error('The competitor profile does not match the reviewed change.');
        } else if (changed[0] === PEOPLE) {
          var beforePeople = clone(current.documents[PEOPLE]), afterPeople = clone(input.documents[PEOPLE]);
          if (!Array.isArray(beforePeople.people) || !Array.isArray(afterPeople.people) ||
              beforePeople.people.length !== afterPeople.people.length)
            throw new Error('V2 can only update an existing biography.');
          var beforeRows = beforePeople.people, afterRows = afterPeople.people, bioChanges = 0;
          delete beforePeople.people; delete afterPeople.people;
          if (norm(beforePeople) !== norm(afterPeople)) throw new Error('V2 cannot change other profile data.');
          beforeRows.forEach(function (before, i) {
            var after = afterRows[i], oldBio = before.bio, newBio = after && after.bio;
            if (!after) throw new Error('The profile is missing.');
            delete before.bio; delete after.bio;
            if (norm(before) !== norm(after)) throw new Error('V2 cannot change identity or other profile data.');
            if (oldBio !== newBio) {
              if (typeof newBio !== 'string' || newBio.length > 700) throw new Error('The profile biography is invalid.');
              bioChanges++;
            }
          });
          if (bioChanges !== 1) throw new Error('Review exactly one biography change.');
        }
        var errors = AI.validateDocuments(input.documents).filter(function (issue) { return issue.level === 'error'; });
        if (errors.length) throw new Error(errors.map(function (issue) { return issue.path + ': ' + issue.msg; }).join('\n'));
        if (finalityConfirmation) recordTimingReason('Confirmed ' + finalitySpec.mode.toUpperCase() + ' classification final');
        if (!seasonCreate && !personNumbers && !personPhoto && !finalityConfirmation && !activeRallyUpdate && !siteBasics && !siteLink && (adjustment || simpleScoring || classAssignments || changed[0] !== PREPARATION && changed[0] !== PEOPLE))
          recordTimingReason(input.reason);
        changed.forEach(function (path) { putDoc(path, clone(input.documents[path])); });
        if (photoChange && photoChange.photo) {
          var photo = photoChange.photo, path = photoPath(photo.id);
          var originalPeople = A.docs[PEOPLE] && A.docs[PEOPLE].orig ? JSON.parse(A.docs[PEOPLE].orig) : null;
          var originalPerson = originalPeople && (originalPeople.people || []).filter(function (person) { return person.id === photo.id; })[0];
          if (photo.deleted && A.bins[path] && !A.bins[path].deleted &&
              (!originalPerson || originalPerson.photo !== 'db:' + photo.id)) delete A.bins[path];
          else A.bins[path] = photo.deleted ? { deleted: true } : { b64: photo.b64, deleted: false };
        }
        if (personCreate || personIdentity) A.v2ProfileGuard = true;
        if (personPhoto) A.v2PhotoGuard = true;
        if (siteBasics || siteLink || activeRallyUpdate) A.v2SiteGuard = true;
        A.v2Revision++; updateBadge();
        return A.v2Revision;
      },
      publicationReview: function (contract) {
        var source = checkReview(contract), review = publicationReview();
        return {
          revision: source.revision,
          actor: source.actor,
          changes: review.list.map(function (item) {
            return { label: label(item.path), kind: item.kind, binary: Boolean(item.binary),
              diff: item.binary ? [] : diffLines(item.before || '', item.kind === 'delete' ? '' : item.text).slice(0, 500) };
          }),
          errors: review.errors, warnings: review.warnings, people: review.people,
          unresolvedEntries: review.unresolvedEntries,
          privateOnly: review.privateOnly, hasPrivateNumbers: hasPrivateMembershipNumbers(),
          message: timingHistoryMessage() || (A.pubMsg != null ? A.pubMsg : autoMessage(review.list)),
          messageLocked: Boolean(timingHistoryMessage()), outcomeUncertain: outcomeUncertain
        };
      },
      publishReviewed: async function (revision, message, contract) {
        checkReview(contract, revision);
        if (outcomeUncertain) throw new Error('The previous save could not be verified. Do not retry until its History and revision have been checked.');
        if (typeof message !== 'string' || !message.trim() || message.length > 200)
          throw new Error('Enter a History description of up to 200 characters.');
        if (publicationReview().errors.length) throw new Error('Resolve the review errors before publishing.');
        reviewInProgress = true;
        try {
          var result = await publish(message.trim());
          checkSession(version, user);
          A.v2Revision = revision + 1;
          A.pubMsg = null; A.undoMsg = null; A.conflict = null;
          updateBadge();
          return result;
        } catch (error) {
          if (error.outcomeUncertain) outcomeUncertain = true;
          // A failed rebase may have changed the local review, even without a commit.
          if (version === sessionVersion && A.v2Revision !== null) A.v2Revision++;
          throw error;
        } finally { reviewInProgress = false; }
      },
      downloadWorkingBackup: async function (contract) {
        checkReview(contract);
        var text = await backupText();
        read();
        download('nr-rally-backup-' + new Date().toISOString().slice(0, 10) + '.json', text);
      },
      publicationHistory: async function (contract) {
        checkReview(contract);
        var groups = await loadHistory();
        read();
        return groups.slice(0, 40).map(function (group) {
          return { id: group.group, at: when(group.at), by: group.by, message: group.message,
            labels: group.items.map(function (item) { return label(item.path); }),
            undoable: canUndoReviewed(group) };
        });
      },
      stagePublicationUndo: async function (revision, id, contract) {
        checkReview(contract, revision);
        if (outcomeUncertain || changes().length)
          throw new Error('Resolve the pending save or finish staged changes before undoing a History entry.');
        reviewInProgress = true;
        try {
          var groups = await loadHistory();
          read();
          var group = groups.slice(0, 40).find(function (entry) { return entry.group === id; });
          if (!group || !canUndoReviewed(group))
            throw new Error('This change can no longer be safely undone here. The data changed since that History entry or includes a photo.');
          if (!stageUndo(group)) return false;
          A.undoMsg = 'Undo: ' + group.message;
          A.v2Revision++;
          updateBadge();
          return true;
        } finally { reviewInProgress = false; }
      },
      discardReviewed: async function (revision, contract) {
        checkReview(contract, revision);
        if (outcomeUncertain) throw new Error('Keep a backup and verify the previous save before discarding this review.');
        reviewInProgress = true;
        try {
          await reload();
          read();
          A.v2Revision = revision + 1;
        } finally { reviewInProgress = false; }
      },
      stageBackupRestore: async function (revision, file, contract) {
        checkReview(contract, revision);
        if (outcomeUncertain || changes().length || pendingTiming())
          throw new Error('Resolve the pending save or finish staged changes before restoring a backup.');
        reviewInProgress = true;
        try {
          var backup = readBackup(await file.text());
          read();
          if (!window.confirm('Replace the working copy with this backup? Unreviewed form inputs are not included. Nothing changes on the website until you review and publish.')) return false;
          await stageAll(backup);
          A.pubMsg = 'Restore reviewed working backup';
          A.v2Revision++;
          updateBadge();
          return true;
        } finally { reviewInProgress = false; }
      },
      pdfSeasons: function (contract) {
        requirePdfHost(contract);
        return years();
      },
      publishedPdfChoices: async function (year, mode, contract) {
        requirePdfScope(year, mode, contract);
        var snapshot = await pdfPublished(year, version, user);
        read();
        return pdfChoices(snapshot, mode).map(function (item) {
          var display = item.display;
          return { id: item.id, name: display && display.name || item.id,
            status: display && display.state || 'Unavailable',
            available: !!(display && display.published && display.rows.length) };
        });
      },
      downloadPublishedPdf: async function (year, mode, id, contract) {
        requirePdfScope(year, mode, contract);
        return exportPublishedPdf(year, mode, id);
      },
      openImportTool: function (selectedYear, contract) {
        return openUtility(selectedYear, contract, viewAIImport);
      },
      openIdentityTool: function (selectedYear, sourceId, contract) {
        checkReview(contract);
        if (!(getDoc(PEOPLE) && getDoc(PEOPLE).people || []).some(function (person) { return person.id === sourceId; }))
          throw new Error('The competitor is missing. Refresh the directory before editing.');
        return openUtility(selectedYear, contract, function () { return viewCompetitor(sourceId); });
      },
      openSettingsTool: function (selectedYear, area, contract) {
        checkReview(contract);
        if (area !== 'site' && area !== 'season') throw new Error('Choose a supported settings tool.');
        if (area === 'season' && years().indexOf(selectedYear) < 0)
          throw new Error('Create the working season before opening advanced settings.');
        return openUtility(selectedYear, contract, area === 'site' ? viewSite : viewSeason);
      },
      openResultsImport: function (selectedYear, contract) {
        checkReview(contract);
        var rounds = season(selectedYear) && season(selectedYear).rounds || [];
        if (!rounds.length) throw new Error('Add an NR calendar round before importing its classification.');
        var selected = '';
        return openUtility(selectedYear, contract, function () {
          return pageHead(selectedYear + ' · Northern Regions', 'Classification import',
            'Import from copied official PDF text or CSV. Imported rows remain staged until reviewed in v2.') +
            '<div class="card">' + fld('Target round', select(function (id) {
              if (A.imp && A.imp.id === selected && A.imp.text &&
                !window.confirm('Discard the pasted text and switch rounds?')) { render(); return; }
              A.imp = null;
              selected = id;
              render();
            }, selected, [['', 'Choose a round']].concat(rounds.map(function (round) {
              var event = eventById(round.eventId);
              return [round.id, round.id + (event ? ' · ' + event.name : '')];
            })), 'id="v2ImportRound"')) +
            '</div>' + (selected ? importPanel(selected, true) : '');
        });
      },
      close: function (unfinished) {
        read();
        if (reviewInProgress || outcomeUncertain) throw new Error('Resolve the publication outcome before leaving this workspace.');
        if (unfinished && !window.confirm('Unfinished v2 input cells will be lost when this workspace closes. Reviewed changes remain staged in the existing admin. Close anyway?')) return;
        A.v2Resume = norm({ revision: A.v2Revision, documents: workingDocs(), bins: A.bins });
        frame.remove(); delete window.NRV2AdminHost;
        render();
      },
      signOut: async function (unfinished) {
        read();
        if (reviewInProgress || outcomeUncertain) throw new Error('Resolve the publication outcome before signing out.');
        if (unfinished && !window.confirm('Unreviewed inputs will be lost when you sign out. Continue?')) return;
        await signOut();
      },
      handoff: function (unfinished, programmeId) {
        read();
        if (reviewInProgress || outcomeUncertain) throw new Error('Resolve the publication outcome before leaving this workspace.');
        var prep = getDoc(PREPARATION);
        var plan = prep && prep.programmes.filter(function (item) { return item.id === programmeId; })[0];
        var target = plan && preparationSeason(prep, plan.seasonId);
        if (!target || years().indexOf(target.year) < 0 || !season(target.year))
          throw new Error('The saved private preparation could not be found. Review it again before opening results.');
        if (unfinished && !window.confirm('Unfinished v2 inputs will be lost. Reviewed preparation remains staged in the existing admin. Continue?')) return;
        A.preparationHandoff = programmeId;
        frame.remove(); delete window.NRV2AdminHost;
        A.year = target.year;
        go(target.mode === 'nr' ? '#/results' : '#/rallyesport/events');
      },
      handoffSeason: function (unfinished, seasonId) {
        read();
        if (reviewInProgress || outcomeUncertain) throw new Error('Resolve the publication outcome before leaving this workspace.');
        var prep = getDoc(PREPARATION);
        var target = preparationSeason(prep, seasonId);
        if (!target || !prep || !(prep.seasons || []).some(function (item) { return item.id === seasonId; }))
          throw new Error('The saved private season plan could not be found.');
        if (unfinished && !window.confirm('Unfinished v2 inputs will be lost. Reviewed preparation remains staged in the existing admin. Continue?')) return;
        frame.remove(); delete window.NRV2AdminHost;
        if (years().indexOf(target.year) >= 0 && season(target.year)) {
          A.year = target.year;
          go('#/season');
        } else {
          A.newSeason = { year: target.year, from: years()[0], current: false };
          go('#/');
          toast('Review the prefilled year under Start the next season. No season has been created yet.', 'good');
        }
      },
      openLegacy: function (unfinished, section, sourceId, selectedYear) {
        read();
        if (reviewInProgress || outcomeUncertain) throw new Error('Resolve the publication outcome before leaving this workspace.');
        var routes = { competitors: '#/competitors', site: '#/site', history: '#/history', backups: '#/' };
        var destination = Object.prototype.hasOwnProperty.call(routes, section) ? routes[section] : null;
        if (section === 'person') {
          if (typeof sourceId !== 'string' || !sourceId) throw new Error('A competitor identity is required.');
          var matches = (getDoc(PEOPLE) && getDoc(PEOPLE).people || []).filter(function (person) {
            return person.id === sourceId;
          });
          if (matches.length !== 1) throw new Error('The competitor is missing or ambiguous. Refresh before editing.');
          if (!/^\d{4}$/.test(String(selectedYear)) || years().indexOf(+selectedYear) < 0 || !season(+selectedYear))
            throw new Error('Establish the selected season in the existing admin before editing its competitor classes.');
          destination = '#/competitor/' + encodeURIComponent(sourceId);
        }
        if (!destination) throw new Error('This existing admin section is not supported.');
        if (unfinished && !window.confirm('Unfinished v2 inputs will be lost. Reviewed changes remain staged in the existing admin. Continue?')) return;
        if (section === 'person') A.year = +selectedYear;
        frame.remove(); delete window.NRV2AdminHost;
        go(destination);
      }
    };
    function requirePdfHost(contract) {
      if (contract !== V2_HOST_CONTRACT) throw new Error('The workspace and admin versions do not match. Reload the admin.');
      read();
    }
    function requirePdfScope(year, mode, contract) {
      requirePdfHost(contract);
      if (years().indexOf(year) < 0 || mode !== 'nr' && mode !== 'rs')
        throw new Error('Choose a working season and competition for the published export.');
    }
    function openUtility(selectedYear, contract, view) {
      checkReview(contract);
      if (outcomeUncertain || pendingTiming() || busyCount)
        throw new Error('Resolve the pending operation before opening an advanced tool.');
      return new Promise(function (resolve) {
        var before = norm({ documents: workingDocs(), bins: A.bins });
        if (years().indexOf(selectedYear) >= 0) A.year = selectedYear;
        reviewInProgress = true;
        frame.hidden = true;
        A.v2Tool = { view: view, finish: function () {
          read();
          if (busyCount) throw new Error('Wait for the current action to finish.');
          A.v2Tool = null;
          var changed = before !== norm({ documents: workingDocs(), bins: A.bins });
          if (changed) A.v2Revision++;
          reviewInProgress = false;
          frame.hidden = false;
          render();
          frame.focus();
          resolve(changed);
        } };
        render();
        window.scrollTo(0, 0);
        var heading = ROOT.querySelector('main h1');
        if (heading) { heading.tabIndex = -1; heading.focus(); }
      });
    }
    frame.src = '../assets/admin-v2/admin.html' + ADMIN_ASSET_QUERY;
    document.body.appendChild(frame);
  }
  function pendingTiming() {
    return Object.keys(A.rsTimingDrafts).length + Object.keys(A.nrTimingDrafts).length + Object.keys(A.nrStageInputs).length;
  }
  function membershipContractError() {
    return !MI || MI.version !== 1 ? 'The private membership-number tools are missing or out of date. Reload the admin and all of its assets before using this feature.' : '';
  }
  function entryContractError() {
    if (!E || E.rallyeSportRawTimingContractVersion !== 1 || typeof E.ingestRallyeSportTiming !== 'function' ||
      E.rallyeSportTimingCorrectionContractVersion !== 1 || typeof E.correctRallyeSportTiming !== 'function' ||
      typeof E.correctNrTiming !== 'function' || typeof E.linkRallyeSportTiming !== 'function' ||
      typeof E.syncLinkedRallyeSportTiming !== 'function') {
      return 'RS timing scripts are missing or out of date. Refresh before restoring or publishing; nothing has been published.';
    }
    if (!E || E.rallyeSportEntryListContractVersion !== 1 || typeof E.validateRallyeSportEntryLists !== 'function') {
      return 'RS entry-list scripts are missing or out of date. Refresh this page before restoring or publishing; nothing has been published.';
    }
    if (!E || E.analyticsContractVersion !== 1 || typeof E.validateAnalytics !== 'function') {
      return 'Analytics scripts are missing or out of date. Refresh this page with Ctrl+Shift+R before restoring or publishing; nothing has been published.';
    }
    if (E.rallyeSportContractVersion !== 2 || typeof E.validateRallyeSport !== 'function' || typeof E.projectRallyeSport !== 'function' ||
      typeof E.rallyeSportEntryPolicy !== 'function' || typeof E.rallyeSportLaunchRS0 !== 'function' ||
      E.rallyeSportClassOrderContractVersion !== 1 || E.rallyeSportManualEntryContractVersion !== 1 ||
      typeof E.rallyeSportClassOrder !== 'function' ||
      typeof E.rallyeSportClassOrderDigest !== 'function') {
      return 'RallyeSport scripts are missing or out of date. Refresh this page with Ctrl+Shift+R before restoring or publishing; nothing has been published.';
    }
    if (!E || E.rallyNoticeContractVersion !== 1 || typeof E.validateActiveRally !== 'function' || typeof E.nrcDestination !== 'function') {
      return 'Rally-notice scripts are missing or out of date. Refresh this page with Ctrl+Shift+R before restoring or publishing; nothing has been published.';
    }
    if (E.nrNationalEntryContractVersion !== 1 || typeof E.validateNrNationalEntries !== 'function' ||
      typeof E.nrNationalEntryReviewDigest !== 'function') {
      return 'National entry review scripts are missing or out of date. Refresh this page before restoring or publishing; nothing has been published.';
    }
    if (!E || E.entryContractVersion !== 2 || typeof E.validateEntryLists !== 'function' || typeof E.entryEvidenceLoss !== 'function' ||
      !AI || AI.entryContractVersion !== 2 || typeof AI.validateDocuments !== 'function' ||
      typeof E.finalityDowngrade !== 'function' || typeof AI.keepNrComparisonOnFinalReplacement !== 'function' ||
      AI.preparationContractVersion !== 1 || typeof AI.validatePreparation !== 'function' ||
      AI.classificationCorrectionContractVersion !== 2 || typeof AI.updateWorkingClassification !== 'function' ||
      typeof E.timingKey !== 'function' || typeof E.effectiveTimingStages !== 'function' ||
      typeof AI.preparationCatalog !== 'function' || typeof AI.preparationScope !== 'function' ||
      typeof AI.preparationSourceId !== 'function' ||
      typeof AI.nrRulesReviewRequired !== 'function' || typeof AI.confirmSupportedNrRules !== 'function') {
      return 'Entry-aware scripts are missing or out of date. Refresh this page with Ctrl+Shift+R before restoring or publishing; nothing has been published.';
    }
    return membershipContractError();
  }
  function requireEntryContract() { var err = entryContractError(); if (err) throw new Error(err); }
  function publishIssues() {
    var err = entryContractError();
    if (err) return [{ level: 'error', path: SITE, msg: err }];
    var issues = AI.validateDocuments(workingDocs());
    if (pendingTiming()) issues.push({ level: 'error', path: SITE,
      msg: 'Review or discard the pending timing correction before publishing.' });
    changes().forEach(function (change) {
      if (change.kind !== 'update' || change.binary) return;
      var isRound = /^data\/seasons\/\d+\/rounds\/.+\.json$/.test(change.path);
      if (!isRound && !/^data\/seasons\/\d+\/season\.json$/.test(change.path)) return;
      var before = JSON.parse(change.before), after = getDoc(change.path);
      function checkReplacement(prior, result, mode) {
        var restoringReview = false;
        if (A.undoMsg && E.currentFinalityAccepted(prior, mode, true) &&
            !Object.prototype.hasOwnProperty.call(result, 'currentFinalityReview')) {
          var withoutReview = clone(prior); delete withoutReview.currentFinalityReview;
          restoringReview = norm(withoutReview) === norm(result);
        }
        if (E.finalityDowngrade(prior, result, mode) && !restoringReview) {
          var needsReconfirmation = A.v2Revision !== null && E.currentFinalityAccepted(prior, mode, true) &&
            E.sourceFinality(prior, mode) === E.sourceFinality(result, mode);
          issues.push({ level: 'error', path: change.path, msg: result.id + (needsReconfirmation ?
            ': This edit invalidated the earlier finality confirmation. Open v2 and confirm the corrected classification as final before publishing.' :
            ': A provisional sheet cannot replace an already-final classification.') });
        }
      }
      if (isRound) {
        checkReplacement(before, after, 'nr');
        var target = season(Number(change.path.split('/')[2]));
        if (E.sourceFinality(before, 'nr') === 'provisional' && E.sourceFinality(after, 'nr') === 'final' &&
          target && target.msa && (target.msa.confirmedRounds || []).indexOf(after.id) >= 0 &&
          !AI.keepNrComparisonOnFinalReplacement(before, after)) issues.push({ level: 'error', path: change.path,
          msg: 'The final classification changes sporting values. Clear the previous MSA comparison before publishing and recheck it against the published MSA points.' });
      } else {
        var priorResults = (before.rallyesport || {}).results || [];
        ((after.rallyesport || {}).results || []).forEach(function (result) {
          checkReplacement(priorResults.find(function (prior) { return prior.eventId === result.eventId; }), result, 'rs');
        });
      }
    });
    if (MI) MI.validateNumbersDoc(getDoc(MEMBERSHIP_NUMBERS), getDoc(PEOPLE) || { people: [] }).forEach(function (message) {
      issues.push({ level: 'error', path: MEMBERSHIP_NUMBERS, msg: message });
    });
    return issues;
  }
  function label(p) {
    var m;
    if (p === SITE) return 'Site & info';
    if (p === PEOPLE) return 'Competitors';
    if (p === MEMBERSHIP_NUMBERS) return 'Private membership numbers';
    if (p === PREPARATION) return 'Private rally preparation';
    if ((m = p.match(/^data\/seasons\/(\d+)\/season\.json$/))) return m[1] + ' season settings & calendar';
    if ((m = p.match(/^data\/seasons\/(\d+)\/rounds\/(.+)\.json$/))) return m[1] + ' ' + m[2] + ' results';
    if ((m = p.match(/^data\/people\/(.+)\.\w+$/))) return 'Photo: ' + m[1];
    return p;
  }
  function knownNames(kind) {
    var idx = E.peopleIndex(getDoc(PEOPLE) || { people: [] }), unknown = {};
    years().forEach(function (y) {
      var s = season(y); if (!s) return;
      if (kind !== 'results') (s.entryLists || []).forEach(function (l) { l.entries.forEach(function (e) {
        [e.driver, e.codriver].forEach(function (n) {
          if (!E.normName(n)) return; var x = idx.resolve(n); if (!x.known) unknown[x.name] = 1;
        });
      }); });
      if (kind !== 'entries') (s.rounds || []).forEach(function (r) {
        var raw = rawRound(r.id, y); if (!raw) return;
        (raw.entries || []).concat(raw.extraStarts || []).forEach(function (e) {
          [e.driver, e.codriver, e.credit && e.credit.driver, e.credit && e.credit.codriver].forEach(function (n) {
            if (!E.normName(n)) return; var x = idx.resolve(n); if (!x.known) unknown[x.name] = 1;
          });
        });
      });
    });
    return Object.keys(unknown).sort();
  }
  function legacyUnknownNames() {
    var entries = knownNames('entries').map(E.slug);
    return knownNames('results').filter(function (n) { return entries.indexOf(E.slug(n)) < 0; });
  }
  function preparePublishPeople() {
    var entries = knownNames('entries');
    if (entries.length) throw new Error('Resolve entry-list identities in Competitors before publishing: ' + entries.join(', ') + '. Choose an existing profile / verified alias or explicitly add a new competitor; entry names are never auto-added.');
    var unknown = legacyUnknownNames(); if (unknown.length) addPeople(unknown);
  }
  function entryIdentityNotice() {
    var unknown = knownNames('entries'), doc = peopleDoc();
    if (!unknown.length) return '';
    return '<div class="callout warn entry-identities"><div><b>Resolve entry-list identities before publishing.</b> Entry names are never auto-added, even if also printed in results. Match a verified spelling to an existing profile, or explicitly decide that this is a new person. Do not infer identity from a car number.' +
      unknown.map(function (n) {
        var like = E.similarNames(n, doc);
        return '<div class="actions"><b>' + esc(n) + '</b>' + (like.length ? '<span class="small">Looks like: ' + esc(like.join(', ')) + '. Similarity is not identity evidence.</span>' : '') +
          select(function (id) {
            if (!id) return;
            var p = doc.people.filter(function (x) { return x.id === id; })[0];
            if (p && window.confirm('Official evidence confirms "' + n + '" is an alternate spelling of ' + p.name + '? Add it as a verified alias?')) {
              p.aliases = p.aliases || []; p.aliases.push(n); render();
            }
          }, '', [['', 'Match to an existing profile (verified alias)']].concat(doc.people.map(function (p) { return [p.id, p.name]; }))) +
          btn(function () {
            if (window.confirm('Add "' + n + '" as a distinct new competitor? Check existing profiles and official evidence first; this must not be an alternate spelling of an existing person.')) { addPeople([n]); render(); }
          }, 'Add as new competitor: ' + n, 'tiny') + '</div>';
      }).join('') + '</div></div>';
  }
  function addPeople(names) {
    var doc = peopleDoc(), taken = {}; doc.people.forEach(function (p) { taken[p.id] = 1; });
    names.forEach(function (n) { var id = uniqueId(E.slug(n), taken); taken[id] = 1; doc.people.push({ id: id, name: n, aliases: [], bio: '', photo: '', links: {} }); });
    doc.people.sort(function (a, b) { return a.name.localeCompare(b.name); });
  }

  /* ------------------------------------------------------------------ sign-in (Google, via Firebase Authentication)
     The Firebase JavaScript SDK is used only for the Google sign-in pop-up. Data is read and written with
     plain HTTPS calls to the Cloud Firestore REST API, carrying the signed-in user's ID token; the database's
     security rules (docs/firestore.rules) decide what each user may do. Automated tests supply a fake
     sign-in object as window.NR_TEST_AUTH. */
  var FB = window.NR_FIREBASE || {};
  var FB_SDK = '13.2.0';
  var CONFIGURED = !!(FB.projectId && FB.apiKey && FB.authDomain);
  var DB = 'https://firestore.googleapis.com/v1/projects/' + encodeURIComponent(FB.projectId || 'none') + '/databases/(default)/documents';
  var NAME = 'projects/' + (FB.projectId || 'none') + '/databases/(default)/documents/';
  var AUTH = null, AUTH_PENDING = null;
  async function auth() {
    if (AUTH) return AUTH;
    if (window.NR_TEST_AUTH) return (AUTH = window.NR_TEST_AUTH);
    if (AUTH_PENDING) return AUTH_PENDING;
    AUTH_PENDING = initAuth();
    try { return await AUTH_PENDING; } finally { AUTH_PENDING = null; }
  }
  async function initAuth() {
    var app, au;
    try {
      app = await import('https://www.gstatic.com/firebasejs/' + FB_SDK + '/firebase-app.js');
      au = await import('https://www.gstatic.com/firebasejs/' + FB_SDK + '/firebase-auth.js');
    } catch (e) { throw new Error('Couldn\'t load Google sign-in (' + (e && e.message || e) + '). Check your internet connection, or whether a browser extension is blocking www.gstatic.com.'); }
    var a = au.getAuth(app.initializeApp(FB));
    try { await au.setPersistence(a, au.browserSessionPersistence); } catch (e) { /* falls back to the default */ }
    function user() { var u = a.currentUser; return u ? { email: String(u.email || '').toLowerCase(), name: u.displayName || u.email, photo: u.photoURL || '' } : null; }
    AUTH = {
      ready: function () { return a.authStateReady ? a.authStateReady() : Promise.resolve(); },
      user: user,
      signIn: function () { var p = new au.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); return au.signInWithPopup(a, p).then(user); },
      signOut: function () { return au.signOut(a); },
      token: function () { return a.currentUser ? a.currentUser.getIdToken() : Promise.resolve(null); },
      observe: function (fn) { return au.onAuthStateChanged(a, function () { fn(user()); }); }
    };
    return AUTH;
  }
  function authError(e) {
    var c = (e && e.code) || '';
    if (/unauthorized-domain/.test(c)) return 'This web address isn\'t allowed to use Google sign-in yet. In the Firebase console, add ' + location.hostname + ' under Authentication → Settings → Authorized domains.';
    if (/popup-blocked/.test(c)) return 'The browser blocked the Google sign-in window. Allow pop-ups for this site, then try again.';
    if (/operation-not-allowed/.test(c)) return 'Google sign-in isn\'t switched on. In the Firebase console: Authentication → Sign-in method → Google → Enable.';
    if (/network-request-failed/.test(c)) return 'Couldn\'t reach Google. Check your internet connection and try again.';
    if (/invalid-api-key|api-key-not-valid/.test(c)) return 'The Firebase settings in assets/firebase-config.js don\'t match your project. Copy the firebaseConfig block again.';
    return (e && e.message) || String(e);
  }

  /* ------------------------------------------------------------------ the database (Cloud Firestore REST API)
     Layout (see docs/data-model.md):
       docs/{id}        the working data, one JSON document per id (site, people, season_2026, round_2026_R1 …)  — admins only
       public/{id}      the published copy the website reads (site, people, season_<year> bundles)                 — anyone can read
       photos/{id}      profile photos, JPEG as base64                                                              — anyone can read
       history/{id}     one entry per changed document per publish (before/after), grouped by publish               — admins only
       config/admins    { emails: [...] } — who may sign in to the admin
       config/revision  { n, at, by } — bumped by every publish, so a publish built from stale data is refused */
  function fsVal(v) {
    if (v === null || v === undefined) return { nullValue: null };
    if (typeof v === 'string') return { stringValue: v };
    if (typeof v === 'boolean') return { booleanValue: v };
    if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
    if (Array.isArray(v)) return { arrayValue: { values: v.map(fsVal) } };
    return { mapValue: { fields: fsFields(v) } };
  }
  function fsFields(o) { var f = {}; Object.keys(o).forEach(function (k) { if (o[k] !== undefined) f[k] = fsVal(o[k]); }); return f; }
  function fsPlain(v) {
    if (!v) return null;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return +v.integerValue;
    if ('doubleValue' in v) return v.doubleValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('timestampValue' in v) return v.timestampValue;
    if ('arrayValue' in v) return ((v.arrayValue && v.arrayValue.values) || []).map(fsPlain);
    if ('mapValue' in v) return fsObj((v.mapValue && v.mapValue.fields) || {});
    return null;
  }
  function fsObj(fields) { var o = {}; Object.keys(fields || {}).forEach(function (k) { o[k] = fsPlain(fields[k]); }); return o; }
  function docKey(d) { return String(d.name).split('/').pop(); }
  async function fs(method, path, body, opt) {
    opt = opt || {};
    var version = sessionVersion, mode = A.mode;
    if (method !== 'GET' && mode !== 'live') throw new Error('Database writes are only available in the live admin.');
    var headers = {}, tok;
    try {
      tok = AUTH ? await AUTH.token() : null;
      if (A.user && !tok) throw new Error('No sign-in token is available.');
    } catch (e) {
      if (version === sessionVersion && A.user) { clearSession(); signInState.err = 'Sign-in failed: ' + authError(e); render(); }
      throw e;
    }
    if (method !== 'GET') {
      checkSession(version, A.user);
      if (A.mode !== 'live' || !tok) throw new Error('The admin session changed. Nothing was sent.');
    }
    if (tok) headers.Authorization = 'Bearer ' + tok;
    if (body) headers['Content-Type'] = 'application/json';
    var r;
    try { r = await fetch(DB + path, { method: method, headers: headers, cache: 'no-store', body: body ? JSON.stringify(body) : undefined }); }
    catch (e) {
      if (opt.commit) throw uncertainCommit();
      throw new Error('Couldn\'t reach the database. Check your internet connection and try again.');
    }
    var j = null; try { j = await r.json(); } catch (e) { j = null; }
    if (opt.commit && (r.status >= 500 || r.ok && !Array.isArray(j && j.writeResults)))
      throw uncertainCommit();
    if (r.ok) return j;
    if (r.status === 404 && opt.allow404) return null;
    var code = (j && j.error && j.error.status) || '', err = new Error((j && j.error && j.error.message) || ('The database returned ' + r.status));
    err.status = r.status; err.code = code;
    if (r.status === 401 || r.status === 403 || code === 'PERMISSION_DENIED' || code === 'UNAUTHENTICATED') {
      err.denied = true; err.message = 'The database refused this. Your Google account may not be on the admin list, or the database rules haven\'t been set up yet.';
      if (A.mode && version === sessionVersion) { clearSession(); signInState.err = err.message; render(); }
    } else if (opt.commit && (code === 'FAILED_PRECONDITION' || code === 'ALREADY_EXISTS' || code === 'ABORTED' || code === 'NOT_FOUND')) err.conflict = true;
    throw err;
  }
  function uncertainCommit() {
    var error = new Error('The database did not confirm the save. Download a backup and check History and revision before attempting another save.');
    error.outcomeUncertain = true;
    return error;
  }
  async function listAll(coll, extra) {
    var out = [], tok = '';
    do {
      var j = await fs('GET', '/' + coll + '?pageSize=300' + (extra || '') + (tok ? '&pageToken=' + encodeURIComponent(tok) : ''));
      ((j && j.documents) || []).forEach(function (d) { out.push(d); });
      tok = j && j.nextPageToken;
    } while (tok);
    return out;
  }
  function idFor(path) {
    var m;
    if (path === SITE) return 'site';
    if (path === PEOPLE) return 'people';
    if (path === MEMBERSHIP_NUMBERS) return 'membership_numbers';
    if (path === PREPARATION) return 'v2_preparation';
    if ((m = path.match(/^data\/seasons\/(\d+)\/season\.json$/))) return 'season_' + m[1];
    if ((m = path.match(/^data\/seasons\/(\d+)\/rounds\/(.+)\.json$/))) return 'round_' + m[1] + '_' + m[2];
    throw new Error('No database id for ' + path);
  }
  function pathFor(id) {
    var m;
    if (id === 'site') return SITE;
    if (id === 'people') return PEOPLE;
    if (id === 'membership_numbers') return MEMBERSHIP_NUMBERS;
    if (id === 'v2_preparation') return PREPARATION;
    if ((m = id.match(/^season_(\d+)$/))) return seasonPath(m[1]);
    if ((m = id.match(/^round_(\d+)_(.+)$/))) return roundPath(m[1], m[2]);
    return null;
  }
  function photoIdOf(path) { var m = String(path).match(/^data\/people\/(.+)\.jpg$/); return m ? m[1] : null; }
  function revOf(d) { return d ? { n: fsObj(d.fields).n || 0, updateTime: d.updateTime } : null; }
  function adminsOf(d) { return d ? { list: (fsObj(d.fields).emails || []).map(function (x) { return String(x).toLowerCase(); }), updateTime: d.updateTime } : null; }
  function requireAdmin(admins, version, user) {
    checkSession(version, user);
    if (!admins || admins.list.indexOf(user.email.toLowerCase()) < 0) {
      clearSession(); signInState.denied = user.email; render();
      var denied = new Error('This account is not on the admin list.'); denied.denied = true; throw denied;
    }
  }

  async function liveLoad(version, user) {
    var docs = await listAll('docs');
    var res = await Promise.all([fs('GET', '/config/admins', null, { allow404: true }), fs('GET', '/config/revision', null, { allow404: true })]);
    var admins = adminsOf(res[0]);
    requireAdmin(admins, version, user);
    var loaded = {}, meta = {};
    docs.forEach(function (d) {
      var p = pathFor(docKey(d)); if (!p) return;
      var obj; try { obj = JSON.parse(fsObj(d.fields).json); } catch (e) { throw new Error(label(p) + ' in the database isn\'t valid data (' + e.message + ').'); }
      loaded[p] = { orig: norm(obj), obj: obj, deleted: false }; meta[p] = d.updateTime;
    });
    A.docs = loaded; A.meta = meta; A.bins = {}; A.photoCache = {}; A.history = null; A.dropPublic = [];
    A.admins = admins; A.rev = revOf(res[1]);
    A.empty = !A.docs[SITE];
    if (!A.empty) afterLoad();
  }
  async function demoLoad(version, user) {   // explore with the published data; nothing is ever saved
    if (!CONFIGURED) throw new Error('The demo needs the database connection (assets/firebase-config.js).');
    var admins = adminsOf(await fs('GET', '/config/admins', null, { allow404: true }));
    requireAdmin(admins, version, user);
    var staged = await readPublished();
    checkSession(version, user);
    A = newState(); A.mode = 'demo'; A.user = user;
    Object.keys(staged.docs).forEach(function (p) {
      var obj = clone(staged.docs[p]);
      if (/^data\/seasons\/\d+\/season\.json$/.test(p) && obj.rallyesport) delete obj.rallyesport.scoring;
      if (/^data\/seasons\/\d+\/season\.json$/.test(p)) delete obj.nrNationalEntries;
      A.docs[p] = { orig: norm(obj), obj: obj, deleted: false };
    });
    afterLoad();
  }
  async function readPublished() {   // the published copy (public/ documents), which anyone can read
    async function pub(id) { var d = await fs('GET', '/public/' + encodeURIComponent(id), null, { allow404: true }); return d ? JSON.parse(fsObj(d.fields).json) : null; }
    var out = { docs: {} }, s = await pub('site');
    if (!s) throw new Error('Nothing has been published yet, so there\'s nothing to explore in the demo.');
    out.docs[SITE] = s; out.docs[PEOPLE] = (await pub('people')) || { people: [] };
    var ys = (s.seasons || []).map(function (x) { return x.year; });
    for (var i = 0; i < ys.length; i++) {
      var b = await pub('season_' + ys[i]); if (!b) continue;
      out.docs[seasonPath(ys[i])] = b.season;
      Object.keys(b.rounds || {}).forEach(function (id) { out.docs[roundPath(ys[i], id)] = b.rounds[id]; });
    }
    return out;
  }
  function afterLoad() {
    peopleDoc();
    var ys = years();
    if (A.year == null || ys.indexOf(A.year) < 0) A.year = ys.indexOf(+site().currentSeason) >= 0 ? +site().currentSeason : ys[0];
  }
  /* Replace the whole working copy with a set of documents (import or restore). Documents not in the set are
     removed; nothing is saved until you publish. Photos from a backup are staged too. */
  async function stageAll(set) {
    requireEntryContract();
    if (pendingTiming()) throw new Error('Review or discard the pending timing correction before restoring data.');
    var incoming = Object.assign({}, set.docs);
    if (MI) {
      var protectedNumbers = MI.preservePrivateFields(getDoc(MEMBERSHIP_NUMBERS), incoming[MEMBERSHIP_NUMBERS]);
      if (protectedNumbers) incoming[MEMBERSHIP_NUMBERS] = protectedNumbers;
    }
    if (getDoc(PREPARATION) && JSON.stringify(getDoc(PREPARATION)) !== JSON.stringify(incoming[PREPARATION] || null) &&
      !window.confirm('This backup replaces or removes saved private rally preparation. Review the differences before publishing. Restore anyway?'))
      throw new Error('Backup restore cancelled; private preparation retained.');
    var rsLoss = rallyeSportReplacementLoss(set.docs);
    var entryLoss = Object.keys(A.docs).some(function (p) {
      var before = A.docs[p].obj, after = incoming[p];
      return !A.docs[p].deleted && before && E.entryEvidenceLoss(before, after, peopleDoc(), incoming[PEOPLE]);
    });
    if (entryLoss && !window.confirm('This backup removes saved entry-list or national entry review evidence, or replaces crew/source details or day scope. Review the differences. Restore anyway? History records the replacement only when you publish.')) throw new Error('Backup restore cancelled; entry evidence retained.');
    if (rsLoss.length && !window.confirm(rallyeSportLossMessage(rsLoss, 'backup restore'))) throw new Error('Backup restore cancelled; RallyeSport data retained.');
    Object.keys(A.docs).forEach(function (p) { if (!incoming[p]) A.docs[p].deleted = true; });
    Object.keys(incoming).forEach(function (p) {
      var obj = clone(incoming[p]);
      if (A.docs[p]) { A.docs[p].obj = obj; A.docs[p].deleted = false; } else A.docs[p] = { orig: null, obj: obj, deleted: false };
    });
    var ppl = (incoming[PEOPLE] && A.docs[PEOPLE].obj.people) || [];
    for (var i = 0; i < ppl.length; i++) {
      var p = ppl[i], b64 = set.photos && set.photos[p.id];
      if (b64) { A.bins[photoPath(p.id)] = { b64: b64, deleted: false }; p.photo = 'db:' + p.id; }
    }
    afterLoad();
  }
  function rallyeSportReplacementLoss(setDocs) {
    var affected = [];
    Object.keys(A.docs).forEach(function (p) {
      var match = p.match(/^data\/seasons\/(\d+)\/season\.json$/), before = A.docs[p].obj, after = setDocs[p];
      if (!match || !before) return;
      var currentRs = A.docs[p].deleted ? null : before.rallyesport, nextRs = after && after.rallyesport;
      if ((currentRs || nextRs) && norm(currentRs) !== norm(nextRs)) affected.push(match[1]);
    });
    return affected;
  }
  function rallyeSportLossMessage(yearsAffected, operation) {
    return 'This ' + operation + ' will replace or delete RallyeSport data for season ' + yearsAffected.join(', ') +
      ', including entries received, independent events, official classifications/results, source and stage-time evidence, and season-scoped Non-Scoring RS Member decisions. ' +
      'Cancel leaves the working copy unchanged. Continue?';
  }
  function readBackup(text) {
    var b; try { b = JSON.parse(text); } catch (e) { throw new Error('That file isn\'t a backup (it isn\'t valid JSON).'); }
    if (!b || b.format !== 'nr-rally-backup' || !b.docs || !b.docs[SITE]) throw new Error('That file isn\'t a backup made by this admin.');
    return b;
  }
  async function backupText() {
    if (pendingTiming()) throw new Error('Review or discard the pending timing correction before downloading a backup.');
    var out = { format: 'nr-rally-backup', version: 1, exportedAt: new Date().toISOString(), exportedBy: A.user ? A.user.email : 'demo', docs: {}, photos: {} };
    Object.keys(A.docs).sort().forEach(function (p) { if (!A.docs[p].deleted) out.docs[p] = A.docs[p].obj; });
    var ppl = ((out.docs[PEOPLE] || {}).people) || [];
    for (var i = 0; i < ppl.length; i++) {
      var p = ppl[i], bin = A.bins[photoPath(p.id)];
      if (bin && !bin.deleted) out.photos[p.id] = bin.b64;
      else if (/^db:/.test(p.photo || '')) { var b64 = await photoB64(p.photo.slice(3)); if (b64) out.photos[p.id] = b64; }
    }
    return JSON.stringify(out, null, 1);
  }
  async function photoB64(id) {
    if (A.photoCache[id] !== undefined) return A.photoCache[id];
    var d = await fs('GET', '/photos/' + encodeURIComponent(id), null, { allow404: true });
    A.photoCache[id] = d ? fsObj(d.fields).b64 : null;
    return A.photoCache[id];
  }

  /* The published copy: rebuilt from the full working copy on every publish. Only fields meant for the public
     are copied, so private fields added to the working data later never reach the website. */
  function legacyPublicTimingConflicts() {
    var conflicts = [];
    years().forEach(function (year) {
      var rs = (season(year) || {}).rallyesport;
      ((rs && rs.results) || []).forEach(function (result) {
        var field = E.rallyeSportOldReaderConflict(result);
        if (field)
          conflicts.push(year + ' · ' + (result.title || result.id) +
            ': source-backed RS ' + field + ' correction is on hold because older public readers cannot safely read it.');
      });
    });
    return conflicts;
  }
  function publicDocs() {
    if (membershipContractError()) throw new Error(membershipContractError());
    var conflicts = legacyPublicTimingConflicts();
    if (conflicts.length) throw new Error(conflicts.join('\n'));
    var out = [], st = clone(site()); delete st.repo;
    out.push({ id: 'site', json: JSON.stringify(st) });
    out.push({ id: 'people', json: JSON.stringify(MI.publicPeople(peopleDoc())) });
    years().forEach(function (y) {
      var se = season(y); if (!se) return;
      var rounds = {}; (se.rounds || []).forEach(function (r) { var raw = r.results && rawRound(r.id, y); if (raw) rounds[r.id] = AI.projectPublic(raw); });
      out.push({ id: 'season_' + y, json: JSON.stringify({ season: AI.projectPublic(se, peopleDoc()), rounds: rounds }) });
    });
    return out;
  }
  function buildWrites(list, message) {
    var now = new Date().toISOString(), by = A.user.email, group = now.replace(/\D/g, '').slice(0, 14) + '-' + Math.random().toString(36).slice(2, 8);
    var W = [], track = {};
    list.forEach(function (c) {                         // 1. working data, refused if it changed since it was loaded
      if (c.binary) return;
      var pre = A.meta[c.path] ? { updateTime: A.meta[c.path] } : { exists: false }, name = NAME + 'docs/' + idFor(c.path);
      W.push(c.kind === 'delete' ? { 'delete': name, currentDocument: pre } : { update: { name: name, fields: fsFields({ json: c.text, updatedAt: now, updatedBy: by }) }, currentDocument: pre });
      track[W.length - 1] = c.path;
    });
    list.forEach(function (c) {                         // 2. photos
      if (!c.binary) return;
      var name = NAME + 'photos/' + photoIdOf(c.path);
      W.push(c.kind === 'delete' ? { 'delete': name } : { update: { name: name, fields: fsFields({ b64: c.b64, type: 'image/jpeg', updatedAt: now }) } });
    });
    if (list.some(function (c) { return !c.binary && c.path !== MEMBERSHIP_NUMBERS && c.path !== PREPARATION; }))
      publicDocs().forEach(function (d) { W.push({ update: { name: NAME + 'public/' + d.id, fields: fsFields({ json: d.json, updatedAt: now }) } }); });   // 3. the published copy
    var removedSeasons = list.filter(function (c) { return c.kind === 'delete' && /^data\/seasons\/\d+\/season\.json$/.test(c.path); }).map(function (c) { return 'season_' + c.path.split('/')[2]; });
    Array.from(new Set((A.dropPublic || []).concat(removedSeasons))).forEach(function (id) { W.push({ 'delete': NAME + 'public/' + id }); });
    var revAt = W.length;                               // 4. the revision: any publish by someone else since we loaded makes this whole commit fail
    W.push({ update: { name: NAME + 'config/revision', fields: fsFields({ n: (A.rev ? A.rev.n : 0) + 1, at: now, by: by }) }, currentDocument: A.rev ? { updateTime: A.rev.updateTime } : { exists: false } });
    list.forEach(function (c, i) {                      // 5. history, one entry per changed document
      W.push({ update: { name: NAME + 'history/' + group + '-' + i, fields: fsFields({ group: group, at: now, by: by, message: message, path: c.path, kind: c.kind,
        before: c.binary ? null : (c.before || null), after: c.binary || c.kind === 'delete' ? null : c.text }) }, currentDocument: { exists: false } });
    });
    if (W.length > 500) throw new Error('This publish needs ' + W.length + ' writes (maximum 500). Use smaller reviewed imports; nothing was published.');
    W.forEach(function (w) {
      if (w.update && AI.bytes(JSON.stringify(w.update)) > 1048576 - 2048) throw new Error('A database document exceeds the safe 1 MiB limit. Reduce the import or archive size; nothing was published.');
    });
    if (AI.bytes(JSON.stringify({ writes: W })) > 10 * 1024 * 1024) throw new Error('This atomic publish exceeds 10 MiB. Reduce the batch; nothing was published.');
    return { writes: W, track: track, revAt: revAt };
  }
  async function rebase(list) {   // someone else published since we loaded: take their changes, keep ours — unless we both changed the same document
    var mine = {}; list.forEach(function (c) { if (!c.binary) mine[c.path] = true; });
    var docs = await listAll('docs'), rev = await fs('GET', '/config/revision', null, { allow404: true });
    var latest = {}; docs.forEach(function (d) { var p = pathFor(docKey(d)); if (p) latest[p] = d; });
    var clash = Object.keys(mine).filter(function (p) { return (latest[p] ? latest[p].updateTime : null) !== (A.meta[p] || null); });
    if (clash.length) { var err = new Error('Someone else published changes to ' + clash.map(label).join(', ') + ' after you opened the admin.'); err.conflict = true; err.clash = true; throw err; }
    Object.keys(latest).forEach(function (p) {
      if (mine[p]) return;
      var obj = JSON.parse(fsObj(latest[p].fields).json);
      A.docs[p] = { orig: norm(obj), obj: obj, deleted: false }; A.meta[p] = latest[p].updateTime;
    });
    Object.keys(A.docs).forEach(function (p) { if (!latest[p] && !mine[p] && A.meta[p]) { delete A.docs[p]; delete A.meta[p]; } });
    A.rev = revOf(rev);
  }
  function reviewedConflict(message) {
    var err = new Error(message);
    err.conflict = true;
    return err;
  }
  async function publish(message) {
    requireEntryContract();
    if (timingHistoryMessage() && message !== timingHistoryMessage())
      throw new Error('The reviewed timing reasons must be retained exactly in publication History.');
    if (pendingTiming()) throw new Error('Review or discard the pending timing correction before publishing.');
    if (!withoutAutomaticPeople(changes())) preparePublishPeople();
    prepareRallyNotice();
    var list = changes(); if (!list.length) throw new Error('There are no changes to publish.');
    function checkPublish() {
      var errors = publishIssues().filter(function (i) { return i.level === 'error'; });
      if (errors.length) throw new Error(errors.map(function (i) { return label(i.path) + ': ' + i.msg; }).join('\n'));
    }
    checkPublish();
    if (A.mode === 'demo') { markSaved(); return { demo: true, files: list.length }; }
    if (A.mode !== 'live') throw new Error('The admin session changed. Nothing was published.');
    var res, b;
    for (var attempt = 0; ; attempt++) {
      checkPublish();
      b = buildWrites(list, message);
      try { res = await fs('POST', ':commit', { writes: b.writes }, { commit: true }); break; }
      catch (e) {
        if (!e.conflict || e.clash || attempt > 0) throw e;
        if (A.v2PhotoGuard)
          throw reviewedConflict('The database changed after this photo was reviewed. Reload and review it again; nothing was published.');
        if (finalityOnlyChanges(list))
          throw reviewedConflict('The database changed after finality was reviewed. Reload and review the classification again; nothing was published.');
        if (A.v2SiteGuard || siteOnlyChanges(list))
          throw reviewedConflict('The database changed after the site settings were reviewed. Reload and review them again; nothing was published.');
        if ((A.v2ProfileGuard || A.undoMsg) && list.some(function (item) { return item.path === PEOPLE; }))
          throw reviewedConflict('The database changed after this competitor was reviewed. Reload and review the profile again; nothing was published.');
        await rebase(list);
        if (!withoutAutomaticPeople(changes())) preparePublishPeople();
        prepareRallyNotice();
        list = changes();
      }
    }
    var wr = (res && res.writeResults) || [];
    Object.keys(b.track).forEach(function (i) { var p = b.track[i]; if (A.docs[p] && A.docs[p].deleted) delete A.meta[p]; else if (wr[i] && wr[i].updateTime) A.meta[p] = wr[i].updateTime; });
    A.rev = { n: (A.rev ? A.rev.n : 0) + 1, updateTime: wr[b.revAt] && wr[b.revAt].updateTime };
    markSaved(); A.history = null; A.empty = false;
    return { files: list.length, privateOnly: privateOnlyChanges(list),
      privatePreparationOnly: list.length === 1 && list[0].path === PREPARATION };
  }
  function privateOnlyChanges(list) {
    return list.length > 0 && list.every(function (item) {
      return !item.binary && (item.path === PREPARATION || item.path === MEMBERSHIP_NUMBERS);
    });
  }
  function siteOnlyChanges(list) {
    return list.length === 1 && list[0].path === SITE && list[0].kind === 'update';
  }
  function finalityOnlyChanges(list) {
    return list.length > 0 && list.every(function (item) {
      if (item.binary || item.kind !== 'update') return false;
      var before = JSON.parse(item.before), after = JSON.parse(item.text);
      if (/^data\/seasons\/\d+\/rounds\/.+\.json$/.test(item.path)) {
        delete before.currentFinalityReview; delete after.currentFinalityReview;
      } else if (/^data\/seasons\/\d+\/season\.json$/.test(item.path)) {
        var oldResults = before.rallyesport && before.rallyesport.results;
        var newResults = after.rallyesport && after.rallyesport.results;
        if (!Array.isArray(oldResults) || !Array.isArray(newResults) ||
            oldResults.concat(newResults).some(function (result) { return !result || typeof result !== 'object' || Array.isArray(result); })) return false;
        oldResults.forEach(function (result) { delete result.currentFinalityReview; });
        newResults.forEach(function (result) { delete result.currentFinalityReview; });
      } else return false;
      return norm(before) === norm(after);
    });
  }
  function withoutAutomaticPeople(list) {
    return privateOnlyChanges(list) || finalityOnlyChanges(list) || siteOnlyChanges(list) ||
      A.v2PhotoGuard && list.length > 0 && list.every(function (item) { return item.binary || item.path === PEOPLE; }) ||
      (A.v2ProfileGuard || A.undoMsg) && list.length === 1 &&
      !list[0].binary && list[0].path === PEOPLE;
  }
  function markSaved() {
    Object.keys(A.docs).forEach(function (p) { var d = A.docs[p]; if (d.deleted) delete A.docs[p]; else d.orig = norm(d.obj); });
    Object.keys(A.bins).forEach(function (p) { var id = photoIdOf(p), b = A.bins[p]; if (id) A.photoCache[id] = b.deleted ? null : b.b64; });
    A.bins = {}; A.dropPublic = [];
    A.timingReasons = []; A.timingReasonDrafts = {}; A.v2Revision = null; A.v2Resume = null; A.v2ProfileGuard = false; A.v2PhotoGuard = false; A.v2SiteGuard = false;
  }
  function stageRemove(path) { if (photoIdOf(path)) A.bins[path] = { deleted: true }; else dropDoc(path); }
  async function loadHistory() {
    var docs = await listAll('history', '&orderBy=' + encodeURIComponent('at desc'));
    var groups = {}, order = [];
    docs.forEach(function (d) {
      var f = fsObj(d.fields);
      if (!groups[f.group]) { groups[f.group] = { group: f.group, at: f.at, by: f.by, message: f.message, items: [] }; order.push(f.group); }
      groups[f.group].items.push(f);
    });
    return order.map(function (g) { return groups[g]; });
  }
  function stageUndo(g) {
    if (A.timingReasons.length) throw new Error('Publish or discard the reviewed timing batch before staging an undo.');
    var preparationItem = g.items.filter(function (item) { return item.path === PREPARATION; })[0];
    if (preparationItem && norm(getDoc(PREPARATION)) !== norm(preparationItem.after == null ? null : JSON.parse(preparationItem.after)))
      throw new Error('Private preparation has changed since this History entry. Review the current draft before undoing it.');
    var rsLoss = [], nationalLoss = [], membershipUndo = null;
    if (MI) {
      var membershipItem = g.items.filter(function (item) { return item.path === MEMBERSHIP_NUMBERS; })[0];
      if (membershipItem) {
        var membershipBefore = membershipItem.before == null ? null : JSON.parse(membershipItem.before);
        var membershipAfter = membershipItem.after == null ? null : JSON.parse(membershipItem.after);
        var peopleItem = g.items.filter(function (item) { return item.path === PEOPLE; })[0];
        membershipUndo = MI.undoPrivateFields(getDoc(MEMBERSHIP_NUMBERS), membershipBefore,
          membershipAfter, peopleItem && peopleItem.before != null ? JSON.parse(peopleItem.before) : peopleDoc());
      }
    }
    g.items.forEach(function (it) {
      var match = it.path.match(/^data\/seasons\/(\d+)\/season\.json$/), doc = A.docs[it.path];
      if (!match || !doc) return;
      var current = doc.deleted ? null : doc.obj;
      var beforeObj = it.before == null ? null : JSON.parse(it.before);
      var currentRs = current && current.rallyesport, beforeRs = beforeObj && beforeObj.rallyesport;
      if ((currentRs || beforeRs) && norm(currentRs) !== norm(beforeRs)) rsLoss.push(match[1]);
      if (current && current.nrNationalEntries &&
        JSON.stringify(current.nrNationalEntries) !== JSON.stringify(beforeObj && beforeObj.nrNationalEntries)) nationalLoss.push(match[1]);
    });
    if (nationalLoss.length && !window.confirm('This History undo replaces or removes national entry review evidence for ' +
      nationalLoss.join(', ') + '. Review the resulting changes before publishing. Continue?')) return false;
    if (rsLoss.length && !window.confirm(rallyeSportLossMessage(rsLoss, 'History undo'))) return false;
    var before = clone(peopleDoc().people);
    g.items.forEach(function (it) {
      if (photoIdOf(it.path)) return;                   // photos aren't kept in the history
      if (it.before == null && it.path !== MEMBERSHIP_NUMBERS) { if (A.docs[it.path]) dropDoc(it.path); }
      else {
        var obj = it.path === MEMBERSHIP_NUMBERS ? membershipUndo : it.before == null ? null : JSON.parse(it.before);
        if (obj == null) { if (A.docs[it.path]) dropDoc(it.path); }
        else if (A.docs[it.path]) { A.docs[it.path].obj = obj; A.docs[it.path].deleted = false; }
        else A.docs[it.path] = { orig: null, obj: obj, deleted: false };
      }
    });
    var keep = {}; peopleDoc().people.forEach(function (p) { if (/^db:/.test(p.photo || '')) keep[p.photo] = 1; });
    before.forEach(function (p) { if (/^db:/.test(p.photo || '') && !keep[p.photo]) A.bins[photoPath(p.photo.slice(3))] = { deleted: true }; });
    afterLoad();
    return true;
  }
  function canUndoReviewed(group) {
    return group.items.length > 0 && group.items.every(function (item) {
      if (photoIdOf(item.path) || item.path === SITE && item.before == null) return false;
      return norm(getDoc(item.path)) === norm(item.after == null ? null : JSON.parse(item.after));
    });
  }
  async function saveAdmins(list) {   // takes effect immediately (it isn't part of a publish)
    var r = await fs('POST', ':commit', { writes: [{ update: { name: NAME + 'config/admins', fields: fsFields({ emails: list }) }, currentDocument: { updateTime: A.admins.updateTime } }] }, { commit: true });
    A.admins = { list: list, updateTime: r.writeResults[0].updateTime };
  }

  /* ------------------------------------------------------------------ rendering infrastructure */
  var binds = {}, acts = {}, seq = 0, liveRefresh = null;
  function K(fn) { var k = 'k' + (++seq); binds[k] = fn; return k; }
  function ACT(fn) { var k = 'a' + (++seq); acts[k] = fn; return k; }
  function input(fn, value, attrs) { return '<input data-k="' + K(fn) + '" value="' + esc(value == null ? '' : value) + '"' + (attrs ? ' ' + attrs : '') + '>'; }
  function area(fn, value, attrs) { return '<textarea data-k="' + K(fn) + '"' + (attrs ? ' ' + attrs : '') + '>' + esc(value == null ? '' : value) + '</textarea>'; }
  function select(fn, value, opts, attrs) {
    var has = opts.some(function (o) { return String(o[0]) === String(value == null ? '' : value); });
    if (!has && value) opts = opts.concat([[value, value]]);
    return '<select data-k="' + K(fn) + '"' + (attrs ? ' ' + attrs : '') + '>' + opts.map(function (o) { return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(value == null ? '' : value) ? ' selected' : '') + '>' + esc(o[1]) + '</option>'; }).join('') + '</select>';
  }
  function check(fn, on, text, attrs) { return '<label class="chk"><input type="checkbox" data-k="' + K(fn) + '"' + (on ? ' checked' : '') + (attrs ? ' ' + attrs : '') + '><span>' + text + '</span></label>'; }
  function fileIn(fn, accept, text) { return '<label class="btn file-btn"><input type="file" class="sr-only" accept="' + accept + '" data-k="' + K(fn) + '">' + text + '</label>'; }
  function fld(lbl, control, help, cls) { return '<label class="fld' + (cls ? ' ' + cls : '') + '"><span class="fl">' + lbl + '</span>' + control + (help ? '<small>' + help + '</small>' : '') + '</label>'; }
  function btn(fn, text, cls, attrs) { return '<button type="button" class="btn' + (cls ? ' ' + cls : '') + '" data-act="' + ACT(fn) + '"' + (attrs ? ' ' + attrs : '') + '>' + text + '</button>'; }
  function currentFinalityControl(result, mode) {
    var key = A.year + ':' + mode + ':' + result.id;
    var draft = A.finalityDrafts[key];
    if (draft === undefined) draft = result.currentFinalityReview && result.currentFinalityReview.evidence || '';
    var valid = E.currentFinalityAccepted(result, mode, true);
    return '<div class="card"><h4>Current classification finality</h4><p class="small">Record only an explicit confirmation that this exact classification is now final. This is separate from permission to score; it does not establish that technical checks were independently completed. Source wording and notes remain unchanged. Source or row edits invalidate the review.</p>' +
      '<p class="small">' + (valid ? 'Current-finality review matches this snapshot.' : result.currentFinalityReview ? 'Current-finality review is invalid or stale; publishing is blocked.' : 'No current-finality review.') + '</p>' +
      fld('Private confirmation evidence', area(function (v) { A.finalityDrafts[key] = v; }, draft, 'rows="2" maxlength="1000"'),
        'Record the explicit decision, not private competitor data.') +
      '<div class="actions">' + btn(function () {
        var evidence = A.finalityDrafts[key];
        if (evidence === undefined) evidence = draft;
        var candidate = { version: 1, confirmedFinal: true, digest: E.currentFinalityDigest(result, mode), evidence: evidence };
        if (!E.currentFinalityAccepted(Object.assign({}, result, { currentFinalityReview: candidate }), mode, true))
          throw new Error('Provide valid confirmation evidence and a complete source classification before confirming finality.');
        if (!window.confirm('Confirm that the user has explicitly declared this exact classification final? The printed source and any technical-check caveat remain unchanged.')) return;
        result.currentFinalityReview = candidate;
        delete A.finalityDrafts[key]; render();
      }, 'Confirm current finality', 'tiny') +
      (result.currentFinalityReview !== undefined ? btn(function () {
        delete result.currentFinalityReview; delete A.finalityDrafts[key]; render();
      }, 'Remove current-finality review', 'tiny ghost') : '') + '</div></div>';
  }
  function toast(msg, kind) {
    var box = document.getElementById('toasts');
    if (!box) { box = document.createElement('div'); box.id = 'toasts'; box.className = 'toasts'; box.setAttribute('role', 'status'); document.body.appendChild(box); }
    var t = document.createElement('div'); t.className = 'toast ' + (kind || ''); t.textContent = msg; box.appendChild(t);
    setTimeout(function () { t.classList.add('out'); setTimeout(function () { t.remove(); }, 400); }, kind === 'bad' ? 9000 : 4500);
  }
  var busyCount = 0;
  function busy(on) { busyCount += on ? 1 : -1; document.body.classList.toggle('is-busy', busyCount > 0); }
  function runAct(fn, el) {
    try {
      var r = fn(el);
      if (r && typeof r.then === 'function') { busy(true); r.then(function () { busy(false); }, function (e) { busy(false); toast(e.message || String(e), 'bad'); if (window.console) console.error(e); render(); }); }
    } catch (e) { toast(e.message || String(e), 'bad'); if (window.console) console.error(e); }
  }
  var edited = debounce(function () { updateBadge(); if (liveRefresh) { try { liveRefresh(); } catch (e) { if (window.console) console.error(e); } } }, 250);
  ROOT.addEventListener('input', function (ev) {
    var t = ev.target, k = t.getAttribute && t.getAttribute('data-k');
    if (!k || !binds[k] || t.type === 'checkbox' || t.type === 'file' || t.tagName === 'SELECT') return;
    binds[k](t.value, t); edited();
  });
  ROOT.addEventListener('change', function (ev) {
    var t = ev.target, k = t.getAttribute && t.getAttribute('data-k');
    if (!k || !binds[k]) return;
    if (t.type === 'checkbox') runAct(function () { return binds[k](t.checked, t); });
    else if (t.type === 'file') { var files = t.files; if (files && files.length) runAct(function () { return binds[k](files, t); }); t.value = ''; return; }
    else if (t.tagName === 'SELECT') runAct(function () { return binds[k](t.value, t); });
    else { if (t.hasAttribute('data-rerender')) render(); return; }
    edited();
    if (t.hasAttribute('data-rerender')) render();
  });
  ROOT.addEventListener('click', function (ev) {
    var el = ev.target.closest ? ev.target.closest('[data-act]') : null;
    if (!el) return; var fn = acts[el.getAttribute('data-act')]; if (!fn) return;
    ev.preventDefault(); runAct(fn, el);
  });
  window.addEventListener('beforeunload', function (ev) { if (A.mode && (changes().length || pendingTiming() || A.ai && A.ai.text)) { ev.preventDefault(); ev.returnValue = ''; } });
  window.addEventListener('hashchange', function () {
    render();
    if (['rallyesport', 'logic'].indexOf(route().view) >= 0) {
      var heading = ROOT.querySelector('#logicTopicTitle') || ROOT.querySelector('.rs-pane:not([hidden]) h4') || ROOT.querySelector('main h1');
      if (heading) { heading.setAttribute('tabindex', '-1'); heading.focus({ preventScroll: true }); window.scrollTo(0, 0); }
    }
  });

  function route() {
    var parts = (location.hash || '').replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
    return { view: parts[0] || 'dashboard', a: parts[1] || '', b: parts[2] || '', c: parts[3] || '' };
  }
  async function pdfPublished(year, version, user, includeNumbers) {
    if (A.mode !== 'live') throw new Error('PDF export requires the live admin session.');
    checkSession(version, user);
    var before = await fs('GET', '/config/revision');
    var ids = ['public/people', 'public/season_' + year];
    if (includeNumbers) ids.push('docs/people', 'docs/membership_numbers');
    var docs = await Promise.all(ids.map(function (id) {
      return fs('GET', '/' + id, null, { allow404: true });
    }));
    var after = await fs('GET', '/config/revision');
    checkSession(version, user);
    if (!before || !after || !before.updateTime || before.updateTime !== after.updateTime)
      throw new Error('The publication changed while loading. Try again.');
    if (!docs[1]) return { model: null, rounds: {}, revision: after.updateTime };
    var people = docs[0] ? JSON.parse(fsObj(docs[0].fields).json) : { people: [] };
    var bundle = JSON.parse(fsObj(docs[1].fields).json);
    var model = E.buildSeason({ season: bundle.season, rounds: bundle.rounds || {}, people: people, publicProjection: true });
    model.year = +year;
    var privatePeople = includeNumbers && docs[2] ? JSON.parse(fsObj(docs[2].fields).json) : null;
    var numbers = includeNumbers && docs[3] ? JSON.parse(fsObj(docs[3].fields).json) : null;
    if (includeNumbers && !privatePeople) throw new Error('Protected competitor identities are unavailable.');
    return { model: model, rounds: bundle.rounds || {}, season: bundle.season, revision: after.updateTime,
      publicPeople: people, privatePeople: privatePeople, numbers: numbers,
      versions: ids.reduce(function (out, id, index) {
        out[id] = docs[index] ? docs[index].updateTime : null; return out;
      }, {}) };
  }
  async function verifyPdfSnapshot(snapshot, version, user) {
    checkSession(version, user);
    var revision = await fs('GET', '/config/revision');
    var ids = Object.keys(snapshot.versions);
    var docs = await Promise.all(ids.map(function (id) {
      return fs('GET', '/' + id, null, { allow404: true });
    }));
    checkSession(version, user);
    if (!revision || revision.updateTime !== snapshot.revision)
      throw new Error('Published data changed. Reopen PDF exports and try again.');
    docs.forEach(function (doc, index) {
      if ((doc && doc.updateTime || null) !== snapshot.versions[ids[index]])
        throw new Error('Published or protected competitor data changed. Reopen PDF exports and try again.');
    });
  }
  function pdfChoices(snapshot, mode) {
    if (!snapshot.model) return [];
    if (mode === 'rs') return snapshot.model.rallyesport.events.map(function (event) {
      var d = window.NRPublicModel.eventResult(snapshot.model, event.id, 'classification');
      return { id: event.id, display: d };
    });
    return snapshot.model.calendar.map(function (round) {
      return { id: round.id, display: window.NRPublicModel.result(snapshot.model, 'nr', round.id, 'classification') };
    });
  }
  async function exportPublishedPdf(year, mode, id) {
    var version = sessionVersion, user = A.user;
    var current = await pdfPublished(year, version, user, year === 2026);
    var item = pdfChoices(current, mode).filter(function (candidate) { return candidate.id === id; })[0];
    if (!item || !item.display || !item.display.published || !item.display.rows.length)
      throw new Error('No published classification is available for this selection.');
    var raw = mode === 'nr' ? current.rounds[id] : (current.season.rallyesport.results || []).filter(function (result) {
      return result.eventId === id;
    })[0];
    if (!window.NRClassificationPDF) throw new Error('PDF export scripts are unavailable.');
    var numbers = current.numbers ? MI.exportRows(item.display.rows, current.numbers,
      current.privatePeople, current.publicPeople) : null;
    await window.NRClassificationPDF.download(item.display, raw, mode, function () {
      return verifyPdfSnapshot(current, version, user);
    }, numbers);
    var unresolved = numbers ? numbers.reduce(function (count, row) {
      return count + (row.driver.unresolved ? 1 : 0) + (row.codriver.unresolved ? 1 : 0);
    }, 0) : 0;
    return 'Classification PDF downloaded.' + (unresolved ?
      ' Membership numbers omitted for ' + unresolved + ' unresolved crew roles.' : '');
  }
  function viewPdfExports() {
    var html = pageHead('Published results', 'PDF exports', 'Export a published classification. Unpublished working edits are never used.');
    if (A.mode !== 'live') return html + '<div class="card">PDF export is unavailable in simulation. Use an authorized live admin session.</div>';
    var state = A.pdf;
    if (!state || state.year !== A.year) {
      state = A.pdf = { year: A.year, mode: 'rs', id: '', loading: true };
      var version = sessionVersion, user = A.user;
      pdfPublished(state.year, version, user).then(function (snapshot) {
        if (A.pdf !== state || version !== sessionVersion) return;
        state.snapshot = snapshot; state.loading = false;
        if (route().view === 'pdf-exports') render();
      }, function (error) {
        if (A.pdf !== state || version !== sessionVersion) return;
        state.error = error.message; state.loading = false;
        if (route().view === 'pdf-exports') render();
      });
    }
    if (state.loading) return html + '<div class="card">Loading published results…</div>';
    if (state.error) return html + '<div class="card"><p class="bad">' + esc(state.error) + '</p>' +
      btn(function () { A.pdf = null; render(); }, 'Retry') + '</div>';
    var choices = pdfChoices(state.snapshot, state.mode);
    if (!choices.some(function (item) { return item.id === state.id; })) state.id = choices.length ? choices[0].id : '';
    var selected = choices.filter(function (item) { return item.id === state.id; })[0];
    var display = selected && selected.display;
    html += '<div class="card"><div class="form-grid">' +
      fld('Competition', select(function (value) { state.mode = value; state.id = ''; }, state.mode,
        [['rs', 'RallyeSport'], ['nr', 'Northern Regions']], 'data-rerender')) +
      fld('Event or round', select(function (value) { state.id = value; }, state.id,
        choices.length ? choices.map(function (item) { return [item.id, item.display.name]; }) : [['', 'No published events']], 'data-rerender')) +
      '</div><p>Published status: <b>' + esc(display ? display.state : 'Unavailable') + '</b></p>' +
      (!display || !display.published || !display.rows.length ? '<p>No published classification is available for this selection.</p>' : '') +
      btn(async function () {
        toast(await exportPublishedPdf(state.year, state.mode, state.id), 'good');
      }, 'Export Classification PDF', 'primary', !display || !display.published || !display.rows.length ? 'disabled' : '');
    html += '<p class="small muted">Authorized 2026 exports include saved private competitor numbers where identities are verified. Handle downloaded PDFs as private data. PDF rendering uses local pinned libraries only.</p>';
    html += '</div>';
    return html;
  }
  function go(h) {
    if (A.v2Tool && (h === '#/publish' || h === '#/competitors')) { A.v2Tool.finish(); return; }
    if (location.hash === h) render(); else location.hash = h;
  }
  function updateBadge() {
    var n = changes().length, pending = pendingTiming(), el = document.getElementById('chg');
    if (el) { el.textContent = pending ? 'Timing correction awaiting review' :
      n ? n + ' unpublished change' + (n === 1 ? '' : 's') : 'All changes published'; el.className = 'chg' + (n || pending ? ' on' : ''); }
    var pb = document.getElementById('pubBtn'); if (pb) pb.classList.toggle('primary', n > 0 || pending > 0);
  }

  /* ------------------------------------------------------------------ shell */
  var NAV = [['dashboard', 'Dashboard'], ['ai-import', 'AI Import'], ['results', 'Results'], ['pdf-exports', 'PDF exports'], ['events', 'Events & calendar'], ['rallyesport', 'RallyeSport'], ['logic', 'Logic explorer'], ['competitors', 'Competitors'], ['season', 'Season settings'], ['site', 'Site & info'], ['history', 'History'], ['publish', 'Review & publish']];
  function render() {
    var focus = document.activeElement, focusIndex = -1, focusLabel = '';
    if (route().view === 'rallyesport' && focus && ROOT.contains(focus) && focus.hasAttribute('data-k')) {
      focusIndex = Array.prototype.indexOf.call(ROOT.querySelectorAll('main [data-k]'), focus);
      focusLabel = focus.getAttribute('aria-label') || (focus.closest('.fld') && focus.closest('.fld').querySelector('.fl').textContent) || '';
    }
    binds = {}; acts = {}; liveRefresh = null;
    var keepY = window.scrollY;
    if (!A.mode) { ROOT.innerHTML = viewSignIn(); return; }
    if (A.v2Tool) {
      var utility;
      try { utility = A.v2Tool.view(); }
      catch (error) { utility = '<div role="alert">' + esc(error.message) + '</div>'; }
      ROOT.innerHTML = '<main class="adm-main"><div class="actions">' +
        btn(A.v2Tool.finish, 'Return to v2 review') + '</div>' + utility + '</main>';
      return;
    }
    var r = route();
    var html;
    if (!site()) r = { view: 'import' };
    try {
      switch (r.view) {
        case 'import': html = viewImport(); break;
        case 'ai-import': html = viewAIImport(); break;
        case 'results': html = viewResults(r.a); break;
        case 'pdf-exports': html = viewPdfExports(); break;
        case 'events': html = viewEvents(); break;
        case 'rallyesport': html = viewRallyeSport(); break;
        case 'logic': html = viewLogic(r.a, r.b); break;
        case 'competitors': html = viewCompetitors(); break;
        case 'competitor': html = viewCompetitor(r.a); break;
        case 'season': html = viewSeason(); break;
        case 'site': html = viewSite(); break;
        case 'history': html = viewHistory(); break;
        case 'publish': html = viewPublish(); break;
        default: html = viewDashboard();
      }
    } catch (e) { html = '<div class="card empty"><h2>Something went wrong</h2><p class="mono small">' + esc(e.message) + '</p></div>'; if (window.console) console.error(e); }
    var active = r.view === 'competitor' ? 'competitors' : r.view;
    var ys = years();
    var who = A.mode === 'live' ? '<span class="who">' + (A.user.photo ? '<img src="' + esc(A.user.photo) + '" alt="" referrerpolicy="no-referrer">' : '') + '<span><b>' + esc(A.user.name || A.user.email) + '</b><small>' + esc(A.user.email) + '</small></span></span>' :
      '<span class="who demo"><span><b>Demo mode</b><small>Nothing is saved</small></span></span>';
    ROOT.innerHTML = (A.mode === 'demo' ? '<div class="demo-bar">Simulation — practise freely with a copy of the published data; nothing is ever saved. ' + btn(leaveDemo, 'Return to live admin', 'tiny', 'id="leaveDemoBtn"') + '</div>' : '') +
      '<header class="adm-top"><div class="checker" aria-hidden="true"></div><div class="adm-top-in">' +
      '<a class="brand" href="#/"><img class="brand-mark" src="../assets/official-logo.jpg" alt="" width="270" height="143">' +
      '<span class="brand-text"><strong>' + esc((site() && site().siteName) || 'Rally results') + '</strong><span>Admin</span></span></a>' +
      (ys.length ? '<label class="season-sel"><span class="sr-only">Season</span>' + select(function (v) { A.year = +v; A.imp = null; A.open = {}; render(); }, A.year, ys.map(function (y) { return [y, y + ' season']; }), 'id="yearSel"') + '</label>' : '') +
      '<span id="chg" class="chg"></span>' +
      '<a class="btn" id="pubBtn" href="#/publish">Review &amp; publish</a>' + who +
      (A.mode === 'live' ? btn(openV2, 'Open v2', 'tiny', 'id="openV2Btn"') : '') +
      (A.mode === 'live' ? btn(startDemo, 'Practise in simulation', 'tiny', 'id="demoBtn"') : '') +
      '<button type="button" class="btn tiny ghost" id="signOutBtn" data-act="' + ACT(signOut) + '">Sign out</button>' +
      '</div></header><div class="adm-wrap"><nav class="adm-nav" aria-label="Admin sections">' +
      (site() ? NAV : [['import', 'Load the data'], ['publish', 'Review & publish']]).map(function (n) { return '<a href="#/' + n[0] + '"' + (n[0] === active ? ' class="on" aria-current="page"' : '') + '>' + n[1] + '</a>'; }).join('') +
      '<a class="ext" href="../#/' + A.year + '" target="_blank" rel="noopener">View public site ↗</a>' +
      '</nav><main id="main" class="adm-main" data-admin-route="' + esc(location.hash) + '">' + html + '</main></div>';
    updateBadge();
    if (liveRefresh) liveRefresh();
    if (focusIndex >= 0) {
      var replacement = ROOT.querySelectorAll('main [data-k]')[focusIndex];
      var replacementLabel = replacement && (replacement.getAttribute('aria-label') || (replacement.closest('.fld') && replacement.closest('.fld').querySelector('.fl').textContent) || '');
      if (replacement && replacement.tagName === focus.tagName && replacementLabel === focusLabel) replacement.focus({ preventScroll: true });
    }
    window.scrollTo(0, route().view === r.view ? keepY : 0);
  }
  async function signOut() {
    if (A.mode && (changes().length || pendingTiming()) && !window.confirm('You have unpublished changes. Leave and lose them?')) return;
    clearSession(); signInState.denied = ''; signInState.err = '';
    window.history.replaceState(null, '', location.pathname + location.search);
    render();
    try { await (await auth()).signOut(); }
    catch (e) { signInState.err = 'Sign-out failed: ' + authError(e); render(); }
  }
  async function startDemo() {
    if (busyCount) throw new Error('Wait for the current operation to finish before starting the simulation.');
    if ((changes().length || pendingTiming()) && !window.confirm('Discard unpublished live changes and start the simulation?')) return;
    var user = A.user; clearSession(); A.user = user; var version = sessionVersion;
    render();
    try { await demoLoad(version, user); go('#/'); }
    catch (e) { if (version === sessionVersion) { clearSession(); signInState.err = authError(e); render(); } throw e; }
  }
  async function leaveDemo() {
    if (busyCount) throw new Error('Wait for the current operation to finish before leaving the simulation.');
    if ((changes().length || pendingTiming()) && !window.confirm('Discard simulation changes and return to the live admin?')) return;
    clearSession(); render(); await enter();
  }
  function pageHead(eyebrow, title, intro, side) {
    return '<div class="page-head"><div><p class="eyebrow">' + eyebrow + '</p><h1>' + title + '</h1>' + (intro ? '<p>' + intro + '</p>' : '') + '</div>' + (side || '') + '</div>';
  }

  /* The explorer is static documentation inside the normal admin access gate. */
  function logicHash(id) {
    var topic = window.NRAdminLogic.topics.filter(function (item) { return item.id === id; })[0];
    return '#/logic/' + topic.group + '/' + topic.id;
  }
  function filterLogic(query) {
    A.logicQuery = query;
    var q = query.trim().toLowerCase(), count = 0, group = route().a || 'nr';
    ROOT.querySelectorAll('[data-logic-topic]').forEach(function (item) {
      var show = q ? item.getAttribute('data-search').indexOf(q) >= 0 : item.getAttribute('data-group') === group;
      item.hidden = !show; if (show) count++;
    });
    var status = document.getElementById('logicSearchStatus');
    if (status) status.textContent = count + ' topic' + (count === 1 ? '' : 's') + (q ? ' across both competitions and shared workflow' : ' in this section');
  }
  ROOT.addEventListener('input', function (ev) { if (ev.target.id === 'logicSearch') filterLogic(ev.target.value); });
  function viewLogic(groupId, topicId) {
    var catalogue = window.NRAdminLogic;
    if (!catalogue) throw new Error('The logic catalogue is missing. Refresh the admin page to load the matching assets.');
    var group = catalogue.groups.filter(function (item) { return item.id === groupId; })[0] || catalogue.groups[0];
    var topic = catalogue.topics.filter(function (item) { return item.id === topicId && item.group === group.id; })[0];
    if (!topicId) topic = catalogue.topics.filter(function (item) { return item.group === group.id; })[0];
    function link(id, label) {
      var item = catalogue.topics.filter(function (value) { return value.id === id; })[0];
      return '<a href="' + logicHash(id) + '">' + esc(label || item.title) + ' <span aria-hidden="true">&rarr;</span></a>';
    }
    var html = pageHead('Admin reference · read only', 'Logic explorer', 'Follow the archived inputs, decisions and visible outcomes. This reference does not change rules, score a person or certify an official result.');
    html += '<div class="logic-explorer"><nav class="logic-groups" aria-label="Logic competition">' +
      catalogue.groups.map(function (item) { return '<a href="#/logic/' + item.id + '"' + (item.id === group.id ? ' aria-current="page"' : '') + '><b>' +
        esc(item.label) + '</b><span>' + esc(item.description) + '</span></a>'; }).join('') + '</nav>' +
      '<p class="logic-boundary"><b>Scope:</b> This catalogue describes archived NR, RS and shared workflows; it does not explain the v2 simple points profile or determine which policy applies to the selected season (currently ' + A.year +
      '). Review the season settings and v2 points profile separately. No live competitor data is used here. Static source/content is public; private access is unchanged.</p>' +
      '<div class="logic-layout"><aside class="logic-index"><label for="logicSearch"><b>Find a decision</b></label><input id="logicSearch" type="search" value="' +
      esc(A.logicQuery || '') + '" placeholder="Try co-driver, provisional, RS0..." aria-describedby="logicSearchStatus">' +
      '<p id="logicSearchStatus" class="small" role="status"></p><nav aria-label="Logic topics">' +
      catalogue.topics.map(function (item) {
        return '<a data-logic-topic data-group="' + item.group + '" data-search="' + esc(JSON.stringify(item).toLowerCase()) + '" href="' + logicHash(item.id) + '"' +
          (topic && topic.id === item.id ? ' aria-current="page"' : '') + '><small>' + esc(item.group.toUpperCase()) + '</small>' + esc(item.title) + '</a>';
      }).join('') + '</nav></aside><article class="logic-topic">';
    if (!topic) html += '<h2 id="logicTopicTitle">Topic not found in this section</h2><p>Choose an evidenced decision from the index. No rule is inferred for an unknown link.</p>';
    else {
      html += '<p class="logic-kicker">' + esc(group.label) + ' · decision path</p><h2 id="logicTopicTitle">' + esc(topic.title) + '</h2><p>' + esc(topic.intro) +
        '</p><div class="logic-inputs"><b>Inputs to inspect</b><p>' + esc(topic.inputs) + '</p></div>' +
        '<ol class="logic-flow" aria-label="Decision flow">' + topic.nodes.map(function (node, i) {
          return '<li><div class="logic-node-heading"><span class="logic-step" aria-label="Step ' + (i + 1) + '">' + (i + 1) + '</span><h3>' + esc(node.question) +
            '</h3></div><div class="logic-branches">' + node.branches.map(function (branch) {
              return '<div class="logic-branch"><b>' + esc(branch.when) + '</b><p>' + esc(branch.outcome) + '</p>' +
                (branch.next ? link(branch.next, 'Follow this path') : '') + '</div>';
            }).join('') + '</div><details class="logic-evidence"><summary>Evidence for this decision (' + node.evidence.length + ')</summary><ul>' +
            node.evidence.map(function (ref) {
              if (ref.current) return '<li><a href="../' + esc(ref.path) + '" target="_blank" rel="noopener">' + esc(ref.symbol) +
                '</a><code>' + esc(ref.path) + ':' + ref.start + '-' + ref.end + '</code> · served runtime, not the immutable audit baseline</li>';
              var revision = ref.revision || catalogue.baseline;
              var url = 'https://github.com/nrrally/nrrally.github.io/blob/' + revision + '/' + ref.path + '#L' + ref.start + '-L' + ref.end;
              return '<li><a href="' + esc(url) + '" target="_blank" rel="noopener">' + esc(ref.symbol) + '</a><code>' + esc(ref.path) + ':' + ref.start + '-' + ref.end +
                ' (audited immutable revision)</code></li>';
            }).join('') + '</ul></details></li>';
        }).join('') + '</ol>' +
        '<nav class="logic-related" aria-label="Continue exploring"><h3>Connected decisions</h3>' + topic.related.map(function (id) { return link(id); }).join('') + '</nav>';
    }
    html += '<footer class="logic-maintenance">Evidence baseline <code>' + catalogue.baseline.slice(0, 7) + '</code> · ' + catalogue.topics.length +
      ' curated topics. Source links open the audited revision, not changing main, except additions explicitly labelled served runtime. This is a manually maintained explanation, not a second scoring engine or proof that every branch is catalogued. Re-audit when processing changes. External evidence links need GitHub connectivity; the explorer itself renders locally.</footer></article></div></div>';
    liveRefresh = function () { filterLogic(A.logicQuery || ''); };
    return html;
  }

  /* ------------------------------------------------------------------ sign in */
  var signInState = { err: '', denied: '' };
  var observingAuth = false;
  function observeAuth(au) {
    if (observingAuth || !au.observe) return;
    au.observe(function (u) {
      if (A.user && (!u || u.email !== A.user.email)) {
        clearSession(); signInState.err = 'Your sign-in changed. Sign in again.'; render();
      }
    });
    observingAuth = true;
  }
  function googleMark() { return '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.4h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.7Z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24Z"/><path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1Z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9Z"/></svg>'; }
  function viewSignIn() {
    var s = signInState;
    return '<div class="signin"><div class="card signin-card"><div class="checker" aria-hidden="true"></div>' +
      '<p class="eyebrow">Results admin</p><h1>Sign in to edit the site</h1>' +
      '<p>Admins sign in with their Google account. Only accounts on the admin list can see or change the results data.</p>' +
      (!CONFIGURED ? '<div class="callout warn"><div><b>This site isn\'t connected to its database yet.</b> Paste the <code>firebaseConfig</code> block from the Firebase console into <code>assets/firebase-config.js</code>, then upload that file to the website (see the README).</div></div>' : '') +
      (s.denied ? '<div class="callout bad"><div><b>Signed in as ' + esc(s.denied) + ', but this account can\'t open the admin.</b> Ask an existing admin to add this address under Site &amp; info → Admins. Setting up for the first time? Check that the database rules are published and that your address is in <code>config/admins</code> in the Firebase console.<div class="actions">' + btn(signOut, 'Use a different Google account', 'tiny') + '</div></div></div>' : '') +
      (s.err ? '<div class="callout bad"><div><b>Couldn\'t sign in.</b> ' + esc(s.err) + '</div></div>' : '') +
      '<div class="actions">' + (CONFIGURED ? btn(async function () {
        s.err = ''; s.denied = '';
        var au = await auth(); await au.ready(); observeAuth(au);
        try { await au.signIn(); } catch (e) { if (/popup-closed|cancelled-popup/.test((e && e.code) || '')) return; s.err = authError(e); render(); return; }
        await enter();
      }, googleMark() + ' Sign in with Google', 'primary google', 'id="signInBtn"') : '') +
      '</div>' +
      '<p class="small muted">You stay signed in until you close this tab or choose Sign out. Changes are recorded with your name.</p></div></div>';
  }
  async function enter() {   // after Google sign-in: check access, then load the data
    var launchWorkspace = !location.hash;
    var au = await auth(), u = au.user(); if (!u) return;
    clearSession(); A.user = u; var version = sessionVersion;
    try { await liveLoad(version, u); }
    catch (e) { if (version !== sessionVersion) return; clearSession(); if (e.denied) { signInState.denied = u.email; render(); return; } throw e; }
    checkSession(version, u); A.user = u;
    A.mode = 'live'; signInState.err = ''; signInState.denied = '';
    toast('Signed in as ' + u.email, 'good');
    if (launchWorkspace) render();
    else go(A.empty ? '#/import' : '#/');
    if (launchWorkspace) {
      try { await openV2(); }
      catch (error) {
        if (version === sessionVersion) toast('Could not open the admin workspace: ' + error.message, 'bad');
      }
    }
  }
  function viewImport() {
    var html = pageHead('First-time setup or recovery', 'Load the results data', 'The database is empty. Load a backup file once, check it, then publish. After that, everything is edited here. The site\'s code never contains results data.');
    var staged = changes().length;
    html += '<div class="card"><h3>From a backup file</h3><p class="small">A backup downloaded from this admin (Dashboard → Backups). The private project archive holds <code>data-backup-2026-11-06.json</code> with all the 2026 results.</p><div class="actions">' +
      fileIn(async function (files) { await stageAll(readBackup(await files[0].text())); toast('Backup loaded. Check it, then publish.', 'good'); go('#/publish'); }, 'application/json,.json', 'Choose a backup file') + '</div></div>';
    if (staged) html += '<div class="callout"><div>' + staged + ' document' + (staged === 1 ? '' : 's') + ' loaded and waiting. <a href="#/publish">Review &amp; publish</a></div></div>';
    return html;
  }
  function backupCard() {
    return '<div class="card"><h3>Backups</h3><p class="small">A backup is one file holding every season, competitor and photo. Download one each month and keep it in the private project archive. Restoring replaces the working copy with the backup; nothing changes on the site until you publish.</p>' +
      (hasPrivateMembershipNumbers() ? '<p class="small bad"><b>Private data:</b> this backup includes admin-only MSA/RS numbers. Store and share it only through the protected recovery process.</p>' : '') +
      '<div class="actions">' +
      btn(async function () { download('nr-rally-backup-' + new Date().toISOString().slice(0, 10) + '.json', await backupText()); toast('Backup downloaded.', 'good'); }, 'Download a backup', '', 'id="backupBtn"') +
      fileIn(async function (files) {
        var b = readBackup(await files[0].text());
        if (!window.confirm('Replace the working copy with the backup from ' + (b.exportedAt || 'this file').slice(0, 10) + '? Nothing changes on the site until you publish.')) return;
        await stageAll(b); toast('Backup loaded. Review the changes, then publish.', 'good'); go('#/publish');
      }, 'application/json,.json', 'Restore from a backup') + '</div></div>';
  }

  /* ------------------------------------------------------------------ dashboard */
  function viewDashboard() {
    var s = season(), m = model(), cal = (s && s.rounds) || [];
    var done = cal.filter(function (r) { return r.results; }), next = cal.filter(function (r) { return !r.results; })[0];
    var issues = { error: 0, warn: 0 }, perRound = [];
    done.forEach(function (r) {
      var raw = rawRound(r.id); if (!raw) return;
      var iss = E.validateRound(raw, {}); var e = iss.filter(function (x) { return x.level === 'error'; }).length, w = iss.filter(function (x) { return x.level === 'warn'; }).length;
      issues.error += e; issues.warn += w; if (e || w) perRound.push([r.id, e, w]);
    });
    var unknown = knownNames(), nChg = changes().length;
    var html = pageHead(esc(A.mode === 'live' ? 'Signed in as ' + A.user.email : 'Demo'), A.year + ' season', 'Add results after each round, keep competitor profiles up to date and publish when you\'re ready. Nothing goes live until you publish.');
    html += '<div class="grid grid-3">' +
      '<div class="card stat-card"><p class="eyebrow">Rounds with results</p><b>' + done.length + ' / ' + cal.length + '</b><span>' + esc(s ? (s.status || '') : '') + '</span>' +
      (next ? '<a class="btn primary" href="#/results/' + next.id + '">Add ' + next.id + ' results</a>' : (cal.length ? '<span class="small muted">Every round on the calendar has results.</span>' : '<a class="btn" href="#/events">Add events &amp; rounds</a>')) + '</div>' +
      '<div class="card stat-card"><p class="eyebrow">Checks</p><b>' + (issues.error ? issues.error + ' error' + (issues.error === 1 ? '' : 's') : 'No errors') + '</b><span>' + issues.warn + ' warning' + (issues.warn === 1 ? '' : 's') + ' to review</span>' +
      (perRound.length ? '<div class="mini-list">' + perRound.map(function (x) { return '<a href="#/results/' + x[0] + '">' + x[0] + ': ' + (x[1] ? x[1] + ' error' + (x[1] === 1 ? '' : 's') : '') + (x[1] && x[2] ? ', ' : '') + (x[2] ? x[2] + ' warning' + (x[2] === 1 ? '' : 's') : '') + '</a>'; }).join('') + '</div>' : '') + '</div>' +
      '<div class="card stat-card"><p class="eyebrow">Unpublished</p><b>' + (nChg ? nChg + ' change' + (nChg === 1 ? '' : 's') : 'Nothing waiting') + '</b><span>' + (A.mode === 'live' ? 'Publishing updates the public site straight away.' : 'Demo mode never saves.') + '</span>' +
      (nChg ? '<a class="btn primary" href="#/publish">Review &amp; publish</a>' : '') + '</div></div>';
    if (m && m.standings.drivers.length) {
      html += '<div class="section"><div class="section-head"><h2>Standings preview</h2><span class="small muted">Includes unpublished changes</span></div><div class="grid grid-2">' +
        ['drivers', 'codrivers'].map(function (k) {
          return '<div class="card"><h3>' + (k === 'drivers' ? 'Drivers' : 'Co-drivers') + '</h3><table class="data mini"><tbody>' + m.standings[k].slice(0, 6).map(function (r) {
            return '<tr><td class="num">' + r.rank + '</td><td>' + esc(r.name) + (r.eligible ? '' : ' *') + '</td><td><span class="cls ' + esc(r.cls) + '">' + esc(r.cls) + '</span></td><td class="num"><b>' + r.total + '</b></td></tr>';
          }).join('') + '</tbody></table></div>';
        }).join('') + '</div></div>';
    }
    if (unknown.length) html += '<div class="callout" style="margin-top:18px"><div><b>' + unknown.length + ' new name' + (unknown.length === 1 ? '' : 's') + ' in the results</b> will be added to Competitors when you publish: ' + esc(unknown.slice(0, 8).join(', ')) + (unknown.length > 8 ? '…' : '') + '. If one is just another spelling of an existing competitor, add it as an “also printed as” name instead.</div></div>';
    html += '<div class="section"><div class="section-head"><h2>Start the next season</h2></div>' + newSeasonCard() + '</div>';
    html += '<div class="section">' + backupCard() + '</div>';
    return html;
  }
  function newSeasonCard() {
    var ys = years(), next = (ys[0] || new Date().getFullYear()) + 1, st = A.newSeason || (A.newSeason = { year: next, from: ys[0], current: false });
    return '<div class="card"><p style="margin-top:0">Creates an empty calendar for a new year and copies the classes, points scales and minimum starts from an earlier season. NR results, events and documents start empty. RS events, classifications and rules are not copied. Earlier seasons stay on the site; visitors switch with the season picker.</p><p><strong>Copied settings are placeholders, not approved new-year rules.</strong> NR results can be published while points and standings remain unavailable until scoring is configured or supported rules are reviewed in Season settings. Unknown or different rules require implementation, not just confirmation. Do not invent missing calendar details or entry lists. The bundled Getting started guide has its own reference edition and needs a separate annual review.</p><div class="form-grid">' +
      fld('Year', input(function (v) { st.year = numOrNull(v); }, st.year, 'inputmode="numeric" id="nsYear"')) +
      fld('Copy settings from', select(function (v) { st.from = +v; }, st.from, ys.map(function (y) { return [y, y]; }))) +
      '<div class="fld">' + check(function (v) { st.current = v; }, st.current, 'Make it the season the public site opens on') + '</div></div>' +
      '<div class="actions">' + btn(function () {
        var y = st.year, fresh = AI.createEmptySeason(workingDocs(), y, st.from, st.current);
        putDoc(seasonPath(y), fresh.season);
        putDoc(SITE, fresh.site);
        A.year = y; A.newSeason = null; toast(y + ' season created. Add its events and rounds next, then publish.', 'good'); go('#/events');
      }, 'Create season', 'primary', 'id="nsBtn"') + '</div></div>';
  }

  /* ------------------------------------------------------------------ AI preparation and local review */
  function aiSnapshot(year) {
    var docs = workingDocs(), selected = { people: (peopleDoc().people || []).map(function (p) { return { id: p.id, name: p.name, aliases: p.aliases || [] }; }),
      seasons: site().seasons };
    Object.keys(docs).forEach(function (p) { if (p.indexOf('data/seasons/' + year + '/') === 0) selected[p] = docs[p]; });
    return AI.canonical(selected);
  }
  function aiResetReview(st) { st.payload = null; st.preview = null; st.errors = []; st.choices = {}; st.rules = false; st.evidence = false; st.finality = false; st.page = 0; st.identityPage = 0; st.identities = null; }
  function aiContext(st) {
    var se = season(st.year), context = { task: st.task, target: { year: st.year, roundId: st.task === 'results' ? st.roundId : null },
      baseToken: st.token, sourceChecklist: st.sources, calendar: se ? se.rounds.map(function (r) { return { id: r.id, eventId: r.eventId, day: r.day, date: r.date }; }) : [],
      events: se ? se.events.map(function (e) { return { id: e.id, name: e.name, dates: e.dates }; }) : [],
      classes: se ? se.classes : [], existingNames: [] };
    if (st.includeNames) context.existingNames = peopleDoc().people.map(function (p) { return { id: p.id, name: p.name, aliases: p.aliases || [] }; });
    return context;
  }
  function aiRead(st) {
    aiResetReview(st);
    try {
      var p = AI.parse(st.text);
      if (!st.token || p.baseToken !== st.token || p.task !== st.task || p.target.year !== st.year || p.target.roundId !== (st.task === 'results' ? st.roundId : null)) throw new Error('The response does not match this prompt pack/task/target. Generate a pack and ask the AI to copy its target and baseToken.');
      st.payload = p; st.errors = AI.assess(p).errors;
    } catch (e) { st.errors = [e.message]; }
    render();
  }
  function aiPreview(st) {
    if (!st.payload) throw new Error('Read the returned JSON first.');
    if (st.base !== aiSnapshot(st.year)) throw new Error('The target season or identity list changed. Choose Recheck against current draft, then review again.');
    st.preview = AI.plan(st.payload, workingDocs(), st.choices, { rules: st.rules, evidence: st.evidence, finality: st.finality });
    st.errors = st.preview.errors; render();
  }
  function aiIssues(errors, warns) {
    return '<ul class="issues">' + errors.map(function (s) { return '<li class="error"><b>Blocked</b> ' + esc(s) + '</li>'; }).concat((warns || []).map(function (s) { return '<li class="warn"><b>Check</b> ' + esc(s) + '</li>'; })).join('') + '</ul>';
  }
  function aiReviewedSettingsCard(s) {
    if (!s || !s._aiImport) return '';
    var m = s._aiImport, changed = m.signature !== AI.signature(s);
    return '<div class="card"><h3>Imported regulations review</h3><p class="small">' + (changed ? 'Settings or calendar changed since the last rules review. Publishing is blocked.' : 'Supported rules reviewed. Changes to scoring, documents or calendar require a fresh review.') +
      ' Compare the values and every governing clause; AI evidence is not a guarantee.</p><details><summary>Rule declarations and sources</summary><pre class="ai-json">' + esc(JSON.stringify({ rules: m.rules, sources: m.sources }, null, 2)) + '</pre></details>' +
      (changed ? btn(function () {
        if (!m.rules || Object.keys(AI.policy).some(function (k) { return !m.rules[k] || m.rules[k].value !== AI.policy[k] || m.rules[k].assessment !== 'supported'; })) throw new Error('Unsupported rules cannot be approved. Prepare a corrected regulations import.');
        if (!window.confirm('Have you compared ALL changed values with the official regulations and verified that every declared scoring policy still applies? If rules changed, cancel and import the new regulations.')) return;
        m.signature = AI.signature(s); m.approved = true; if (s.msa) s.msa.confirmedRounds = []; render();
      }, 'I reviewed the changed settings against the regulations', '', 'id="aiSettingsApprove"') : '') + '</div>';
  }
  function viewAIImport() {
    var st = A.ai || (A.ai = { task: 'season', year: Math.max.apply(null, years()) + 1, roundId: '', phase: 'regulations', sources: '', includeNames: false,
      text: '', token: '', base: '', prompt: '', errors: [], choices: {}, rules: false, evidence: false, page: 0, search: '' });
    var html = pageHead('Document preparation · local review only', 'AI Import', 'Prepare a season, entries or official results with free ChatGPT or Claude. You upload documents in your own chat; this site never sends them to AI. Nothing is saved until normal publishing.');
    html += '<div class="callout warn"><div><b>AI can be wrong.</b> No prompt guarantees correctness. Use official SSRs/SRs and amendments, entry lists and classifications; verify the cited pages. Sportity links may require login: download the actual files. Free chat accounts do not provide free API access. Never attach backups or private licence/contact information to AI.</div></div>';
    html += aiReviewedSettingsCard(season(st.year));
    function changeTarget(fn) { return function (v) { fn(v); st.token = ''; st.prompt = ''; aiResetReview(st); render(); }; }
    var rounds = (season(st.year) && season(st.year).rounds) || [];
    html += '<div class="card"><h3>1. Choose the task and documents</h3><div class="form-grid">' +
      fld('Task', select(changeTarget(function (v) { st.task = v; st.year = v === 'season' ? Math.max.apply(null, years()) + 1 : A.year; st.roundId = ''; }),
        st.task, [['season', 'New season'], ['amendment', 'Update season / regulations'], ['competitors', 'Entry-list crews & participation'], ['results', 'Official round results']], 'id="aiTask"')) +
      fld('Target year', st.task === 'season' ? input(changeTarget(function (v) { st.year = +v; }), st.year, 'type="number" min="1990" max="2100" id="aiYear"') :
        select(changeTarget(function (v) { st.year = +v; st.roundId = ''; }), st.year, years().map(function (y) { return [y, y]; }), 'id="aiYear"')) +
      fld('Prompt phase', select(function (v) { st.phase = v; st.prompt = ''; render(); }, st.phase, [['regulations', 'Regulations / capability check'], ['setup', 'Calendar, classes and entries'], ['results', 'One official classification']], 'id="aiPhase"')) +
      (st.task === 'results' ? fld('Round', select(changeTarget(function (v) { st.roundId = v; }), st.roundId, [['', 'Choose round']].concat(rounds.map(function (r) { return [r.id, r.id + ' · ' + r.date]; })), 'id="aiRound"')) : '') +
      fld('Document checklist', area(function (v) { st.sources = v; st.prompt = ''; }, st.sources, 'rows="4" id="aiSources"'),
        'List filenames, document kinds, versions/dates and official URLs. Regulations tasks need SSRs and amendments; results need the official classification. Upload documents yourself to the AI.', 'span3') +
      '<div class="fld span3">' + check(function (v) { st.includeNames = v; st.prompt = ''; render(); }, st.includeNames,
        'Include existing names/aliases in the prompt (optional: only share with your chosen AI if appropriate)', 'id="aiNames"') + '</div></div><div class="actions">' +
      btn(function () {
        if (!Number.isInteger(st.year) || st.year < 1990 || st.year > 2100) throw new Error('Choose a valid year.');
        if (st.task === 'season' && season(st.year)) throw new Error('That season exists. Use Update season / regulations.');
        if (st.task !== 'season' && !season(st.year)) throw new Error('Choose an existing season.');
        if (st.task === 'results' && !rounds.some(function (r) { return r.id === st.roundId; })) throw new Error('Choose an existing round.');
        if (!st.sources.trim()) throw new Error('List the official documents you will attach.');
        st.token = crypto.randomUUID(); st.base = aiSnapshot(st.year); aiResetReview(st);
        st.prompt = AI.prompt(aiContext(st), st.phase); render();
      }, 'Generate prompt pack', 'primary', 'id="aiGenerate"') +
      fileIn(async function (files) {
        var text = await files[0].text(); if (AI.bytes(text) > 12 * 1024 * 1024) throw new Error('Saved import draft is too large.');
        var saved; try { saved = JSON.parse(text); } catch (e) { throw new Error('Saved draft is not valid JSON.'); }
        if (!saved || saved.format !== 'nr-rally-ai-draft' || saved.version !== 1 || !saved.state) throw new Error('Choose a saved AI Import draft, not a backup.');
        var v = saved.state;
        if (['season', 'amendment', 'competitors', 'results'].indexOf(v.task) < 0 || !Number.isInteger(v.year) ||
          ['regulations', 'setup', 'results'].indexOf(v.phase) < 0 || ['roundId', 'sources', 'text', 'token', 'base'].some(function (k) { return typeof v[k] !== 'string'; })) throw new Error('Invalid saved import draft.');
        A.ai = { task: v.task, year: v.year, roundId: v.roundId, phase: v.phase, sources: v.sources, includeNames: false, text: v.text,
          token: v.token, base: v.base, prompt: '', errors: [], choices: {}, rules: false, evidence: false, page: 0, search: '' };
        if (v.text) aiRead(A.ai); else render();
      }, 'application/json,.json', 'Resume saved import draft') + '</div></div>';
    if (st.token) {
      if (st.prompt) html += '<div class="card"><h3>2. Copy the prompt and attach your files in the AI chat</h3><p class="small">For large seasons use complete smaller setup/entry batches. Results require one WHOLE round classification with every page and reconciled total rows. Per-page imports replace, never append: combine all pages/batches in your AI chat before returning JSON. Partial responses can be downloaded locally but cannot stage. Free account limits vary.</p>' +
        '<textarea class="mono" rows="8" readonly id="aiPrompt">' + esc(st.prompt) + '</textarea><div class="actions">' +
        btn(async function () { if (!navigator.clipboard) throw new Error('Clipboard unavailable. Select and copy the prompt text above.'); await navigator.clipboard.writeText(st.prompt); toast('Prompt copied.', 'good'); }, 'Copy prompt', '', 'id="aiCopy"') +
        btn(function () { download('ai-import-instructions-' + st.year + '.txt', st.prompt); download('ai-import-contract-v1.json', JSON.stringify(AI.contract, null, 2)); }, 'Download prompt & contract') + '</div></div>';
      html += '<div class="card"><h3>3. Read the returned JSON</h3>' +
        area(function (v) { st.text = v; aiResetReview(st); }, st.text, 'rows="7" class="mono" id="aiJSON" placeholder="Paste one complete JSON object (no Markdown fences)"') +
        '<div class="actions">' + btn(function () { aiRead(st); }, 'Read returned JSON', 'primary', 'id="aiRead"') +
        fileIn(async function (files) {
          if (files[0].size > AI.contract.limits.bytes) throw new Error('JSON exceeds 4 MiB; ask for a smaller batch.');
          st.text = await files[0].text(); aiRead(st);
        }, 'application/json,.json', 'Choose returned JSON') +
        btn(function () { download('ai-import-draft-' + st.year + '.json', JSON.stringify({ format: 'nr-rally-ai-draft', version: 1, state: {
          task: st.task, year: st.year, roundId: st.roundId, phase: st.phase, sources: st.sources, text: st.text, token: st.token, base: st.base
        } }, null, 2)); }, 'Download local import draft') +
        (st.errors.length ? btn(function () { st.prompt = AI.prompt(aiContext(st), st.phase, st.errors); render(); }, 'Generate repair / developer handoff prompt', '', 'id="aiRepair"') : '') + '</div></div>';
    }
    if (st.errors.length) html += '<div class="card" id="aiErrors"><h3>Import blockers</h3>' + aiIssues(st.errors) + '</div>';
    if (!st.payload || AI.assess(st.payload).errors.length) return html;
    var p = st.payload, assessment = AI.assess(p), ids = st.identities || (st.identities = AI.identities(p, peopleDoc())), stale = st.base !== aiSnapshot(st.year);
    html += '<div class="card"><h3>4. Review identities, evidence and rules</h3>' +
      aiIssues([], assessment.warns) +
      (stale ? '<p class="bad-line">The draft changed since this pack was generated. Recheck below; nothing can stage from a stale preview.</p>' : '') +
      '<details><summary>Sources, coverage and field evidence</summary><pre class="ai-json">' + esc(JSON.stringify({ sources: p.sources, coverage: p.coverage, evidence: p.evidence, rules: p.rules, issues: p.issues }, null, 2)) + '</pre></details>' +
      '<p class="small">' + ids.length + ' competitor references. Exact unique names resolve automatically; look-alikes, alias proposals and AI identity suggestions require your decision. No fuzzy merge is automatic.</p>' +
      aiIdentityTable(st, ids) + '<div class="chk-row">' +
      (p.rules ? check(function (v) { st.rules = v; st.preview = null; render(); }, st.rules, 'I verified every supported rule and changed setting against the official regulations', 'id="aiRulesApprove"') : '') +
      check(function (v) { st.evidence = v; st.preview = null; render(); }, st.evidence, 'I checked source coverage, all unclear/missing times and every proposed identity/credit/class/extra-start exception', 'id="aiEvidenceApprove"') +
      (p.rounds.some(function (r) { return AI.needsFinalityReview(r.status); }) ? check(function (v) { st.finality = v; st.preview = null; render(); }, st.finality,
        'I acknowledge this classification is provisional or its finality is unclear; staging does not make it final', 'id="aiFinalityApprove"') : '') +
      '</div><div class="actions">' + btn(function () { aiPreview(st); }, 'Calculate change preview', 'primary', (stale ? 'disabled ' : '') + 'id="aiPreview"') +
      btn(function () { st.base = aiSnapshot(st.year); st.rules = false; st.evidence = false; st.finality = false; st.preview = null; st.identities = null; st.errors = AI.assess(st.payload).errors; render(); }, 'Recheck against current draft', '', 'id="aiRecheck"') + '</div></div>';
    if (st.preview && !st.preview.errors.length) {
      var preview = st.preview, changes = preview.changes;
      html += '<div class="card" id="aiConsequences"><h3>5. Proposed changes (' + changes.length + ' documents)</h3>' + aiIssues([], preview.warns) +
        '<p class="small">Omitted fields and unrelated seasons remain unchanged. Scoped entry lists replace only the reviewed event list and never create starts/points or clear MSA confirmations. Legacy profile-only packs do not log participation. Rules/results changes clear affected MSA confirmations. Nothing switches the public default season automatically.</p>' +
        changes.map(function (c) { return '<details><summary>' + esc(label(c.path)) + '</summary><pre class="ai-json">' +
          esc(JSON.stringify({ before: c.before, after: c.after }, null, 2)) + '</pre></details>'; }).join('') +
        aiStandingsPreview(preview) + aiResultPreview(st, p) + '<div class="actions">' +
        btn(function () {
          if (st.base !== aiSnapshot(st.year)) throw new Error('The draft changed. Recheck and review again.');
          var checked = AI.plan(st.payload, workingDocs(), st.choices, { rules: st.rules, evidence: st.evidence, finality: st.finality });
          if (checked.errors.length) throw new Error(checked.errors.join('\n'));
          checked.changes.forEach(function (c) { putDoc(c.path, clone(c.after)); });
          st.base = aiSnapshot(st.year); st.preview = null; st.errors = []; st.text = ''; A.year = st.year;
          toast(checked.changes.length ? 'Reviewed import staged. Nothing is live until you publish.' : 'No changes: this data is already present.', 'good'); go('#/publish');
        }, 'Stage this reviewed task in the working draft', 'primary', 'id="aiStage"') + '</div></div>';
    }
    return html;
  }
  function aiIdentityTable(st, ids) {
    var search = (st.identitySearch || '').toLowerCase(), candidateSearch = (st.candidateSearch || '').toLowerCase();
    var filtered = ids.filter(function (r) { return (r.name + ' ' + r.ref).toLowerCase().indexOf(search) >= 0; });
    var last = Math.max(0, Math.ceil(filtered.length / 50) - 1); st.identityPage = Math.min(st.identityPage || 0, last);
    return '<div class="form-grid">' +
      fld('Search imported names', input(function (v) { st.identitySearch = v; st.identityPage = 0; }, st.identitySearch, 'data-rerender id="aiIdentitySearch"')) +
      fld('Find another existing profile', input(function (v) { st.candidateSearch = v; }, st.candidateSearch, 'data-rerender id="aiCandidateSearch"'), 'Search name or ID to add matching profiles to the choices (up to 30).') +
      '</div><div class="table-wrap"><table class="data mini"><thead><tr><th>Printed name</th><th>Aliases proposed</th><th>Identity decision</th></tr></thead><tbody>' +
      filtered.slice(st.identityPage * 50, st.identityPage * 50 + 50).map(function (row) {
        var choice = Object.prototype.hasOwnProperty.call(st.choices, row.ref) ? st.choices[row.ref] : row.choice;
        var candidates = peopleDoc().people.filter(function (p) {
          return row.exact.indexOf(p.id) >= 0 || p.id === row.suggested || p.id === choice || row.similar.indexOf(p.name) >= 0;
        });
        if (candidateSearch) peopleDoc().people.filter(function (p) { return (p.id + ' ' + p.name).toLowerCase().indexOf(candidateSearch) >= 0; }).slice(0, 30).forEach(function (p) { if (!candidates.some(function (x) { return x.id === p.id; })) candidates.push(p); });
        return '<tr><td>' + esc(row.name) + (row.similar.length ? '<small> Looks like: ' + esc(row.similar.join(', ')) + '</small>' : '') + '</td><td>' + esc(row.aliases.join(', ')) + '</td><td>' +
          select(function (v) { st.choices[row.ref] = v; st.preview = null; }, choice, [['', 'Choose identity'], ['new', 'New person']].concat(candidates.map(function (p) { return [p.id, p.name]; })), 'aria-label="Identity for ' + esc(row.name) + '"') + '</td></tr>';
      }).join('') + '</tbody></table></div><div class="actions">' +
      btn(function () { st.identityPage--; render(); }, 'Previous names', 'tiny', st.identityPage ? '' : 'disabled') +
      '<span class="small">Names page ' + (st.identityPage + 1) + ' of ' + (last + 1) + '</span>' +
      btn(function () { st.identityPage++; render(); }, 'Next names', 'tiny', st.identityPage < last ? '' : 'disabled') + '</div>';
  }
  function aiStandingsPreview(preview) {
    if (!preview.afterModel) return '';
    return ['drivers', 'codrivers'].map(function (role) {
      var before = {};
      if (preview.beforeModel) preview.beforeModel.standings[role].forEach(function (r) { before[r.id] = r; });
      return '<details><summary>' + (role === 'drivers' ? 'Driver' : 'Co-driver') + ' starts / points / standings consequences</summary><div class="table-wrap"><table class="data mini"><thead><tr><th>Name</th><th>Before starts / points / rank</th><th>After starts / points / rank</th></tr></thead><tbody>' +
        preview.afterModel.standings[role].map(function (r) { var b = before[r.id]; delete before[r.id]; return '<tr><td>' + esc(r.name) + '</td><td>' + (b ? b.starts + ' / ' + b.total + ' / ' + b.rank : 'Not listed') + '</td><td>' + r.starts + ' / ' + r.total + ' / ' + r.rank + '</td></tr>'; }).join('') +
        Object.keys(before).map(function (id) { var r = before[id]; return '<tr><td>' + esc(r.name) + '</td><td>' + r.starts + ' / ' + r.total + ' / ' + r.rank + '</td><td>Removed from this season</td></tr>'; }).join('') + '</tbody></table></div></details>';
    }).join('');
  }
  function aiResultPreview(st, p) {
    var rows = [];
    p.rounds.forEach(function (r) { r.entries.forEach(function (e) { rows.push({ round: r.id, entry: e }); }); });
    var filtered = rows.filter(function (r) { return (r.round + ' ' + r.entry.car + ' ' + r.entry.driverRef + ' ' + r.entry.codriverRef).toLowerCase().indexOf((st.search || '').toLowerCase()) >= 0; });
    var last = Math.max(0, Math.ceil(filtered.length / 50) - 1); st.page = Math.min(st.page || 0, last);
    return '<h3>Result row review (' + rows.length + ' rows)</h3>' + fld('Search round/car/competitor reference', input(function (v) { st.search = v; st.page = 0; }, st.search, 'data-rerender id="aiSearch"')) +
      '<div class="table-wrap"><table class="data mini"><thead><tr><th>Round / car / status</th><th>Driver / co-driver references</th><th>Stage times as printed</th><th>Total</th></tr></thead><tbody>' +
      filtered.slice(st.page * 50, st.page * 50 + 50).map(function (r) { var e = r.entry; return '<tr><td>' + esc(r.round + ' / ' + e.car + ' / ' + e.status) + '</td><td>' + esc(e.driverRef + ' / ' + (e.codriverRef || '')) +
        '</td><td class="mono small">' + esc(e.times.map(function (t) { return t === null ? 'missing' : t; }).join(' | ')) + '</td><td>' + esc(e.total || '') + '</td></tr>'; }).join('') +
      '</tbody></table></div><div class="actions">' + btn(function () { st.page--; render(); }, 'Previous 50', 'tiny', st.page ? '' : 'disabled') +
      '<span class="small">Page ' + (st.page + 1) + ' of ' + (last + 1) + '</span>' + btn(function () { st.page++; render(); }, 'Next 50', 'tiny', st.page < last ? '' : 'disabled') + '</div>';
  }

  /* ------------------------------------------------------------------ results */
  var STATUS = [['classified', 'Classified'], ['DNF', 'DNF'], ['DNS', 'DNS']];
  function classOpts(blank) { var s = season(); return (blank ? [['', blank]] : []).concat((s.classes || []).map(function (c) { return [c.id, c.id]; })); }
  function peopleList() {
    var out = []; peopleDoc().people.forEach(function (p) { out.push(p.name); (p.aliases || []).forEach(function (a) { out.push(a); }); });
    return '<datalist id="dl-people">' + out.sort().map(function (n) { return '<option value="' + esc(n) + '">'; }).join('') + '</datalist>';
  }
  function cleanEntry(e) {
    return { status: e.status || 'classified', pos: e.status && e.status !== 'classified' ? null : numOrNull(e.pos), car: String(e.car || ''), driver: e.driver || '', codriver: e.codriver || '', 'class': E.normClass(e['class']),
      vehicle: e.vehicle || '', stages: numOrNull(e.stages), times: (e.times || []).map(strOrNull), stagePos: (e.stagePos || []).map(numOrNull), pen: strOrNull(e.pen), total: strOrNull(e.total) };
  }
  function ensureArrays(raw) {
    var n = (raw.stages || []).length;
    (raw.entries || []).forEach(function (e) {
      e.times = (e.times || []).slice(0, n); while (e.times.length < n) e.times.push(null);
      e.stagePos = (e.stagePos || []).slice(0, n); while (e.stagePos.length < n) e.stagePos.push(null);
    });
  }
  function preparationComparison(mode) {
    var prep = getDoc(PREPARATION), id = A.preparationHandoff;
    var plan = prep && prep.programmes.filter(function (item) { return item.id === id; })[0];
    var target = plan && preparationSeason(prep, plan.seasonId);
    if (!target || A.year !== target.year || target.mode !== mode) return '';
    var crews = prep.entries.filter(function (entry) { return entry.programmeId === plan.id; });
    var stages = plan.runs.filter(function (run) { return !run.retired && run.included; });
    return '<details class="card" open><summary><h3>Private preparation to compare: ' + esc(plan.name) + '</h3></summary>' +
      '<p class="small">Choose the correct existing event or round and compare its actual results with this private plan. ' +
      'You can explicitly copy these crews and stages into a private results worksheet. Nothing here establishes a start, status or result.</p>' +
      '<p><b>Planned stages:</b> ' + esc(stages.map(function (run) { return run.label; }).join(', ') || 'None') + '</p>' +
      '<div class="table-wrap"><table class="data mini"><thead><tr><th>Car</th><th>Driver</th><th>Co-driver</th><th>Class</th><th>Vehicle</th></tr></thead><tbody>' +
      crews.map(function (entry) { return '<tr><td>' + esc(entry.car) + '</td><td>' + esc(entry.driverLabel) +
        '</td><td>' + esc(entry.codriverLabel) + '</td><td>' + esc(entry.className) + '</td><td>' + esc(entry.vehicleLabel) + '</td></tr>'; }).join('') +
      '</tbody></table></div>' + btn(function () { A.preparationHandoff = null; render(); }, 'Close preparation comparison', 'tiny ghost') + '</details>';
  }
  function preparationWorksheetEditor(mode, targetId, occupied) {
    var prep = getDoc(PREPARATION);
    if (!prep) return '';
    var sheet = (prep.worksheets || []).filter(function (item) {
      return item.year === A.year && item.mode === mode && item.targetId === targetId;
    })[0];
    var plan = prep.programmes.filter(function (item) { return item.id === A.preparationHandoff; })[0];
    var scope = plan && preparationSeason(prep, plan.seasonId);
    if (!sheet) {
      if (occupied || !scope || scope.year !== A.year || scope.mode !== mode) return '';
      return '<div class="card"><h3>Prepare results from ' + esc(plan.name) + '</h3><p class="small">Copies planned stages and crews into a private worksheet. No times, positions or participation statuses are inferred. Save the private draft through Review &amp; publish.</p>' +
        btn(function () {
          var data = season().rallyesport || { results: [] };
          var resultId = mode === 'rs' ? uniqueId(targetId + '-classification', Object.fromEntries((data.results || []).map(function (item) { return [item.id, true]; }))) : targetId;
          var next = AI.preparationWorksheet(workingDocs(), plan.id, A.year, mode, targetId, resultId);
          if (!window.confirm('Copy the planned stages and crews into a private worksheet for this selected ' +
            (mode === 'nr' ? 'round' : 'event') + '? No results or starts will be created.')) return;
          prep.worksheets = prep.worksheets || []; prep.worksheets.push(next);
          toast('Private worksheet staged. Use Review & publish to save it without changing the public site.', 'good'); render();
        }, 'Create private results worksheet', 'tiny', 'id="createPreparationWorksheet"') + '</div>';
    }
    if (occupied) return '<div class="card"><h3>Private results worksheet retained</h3><p class="small">This target now has a classification. The private worksheet is preserved and cannot overwrite it.</p></div>';
    function field(label, key, value, attrs) {
      return fld(label, input(function (v) { sheet[key] = v; }, value, attrs || ''));
    }
    var html = '<div class="card" id="preparationWorksheet"><h3>Private results worksheet</h3>' +
      '<p class="small">This worksheet is private and is not a classification. Enter the actual status, times and positions; save unfinished work through Review &amp; publish. Source links and documents are optional.</p>' +
      '<div class="form-grid">' + field('Worksheet classification title', 'title', sheet.title) +
      field('Worksheet classification status', 'status', sheet.status) +
      field('Worksheet source title (optional)', 'sourceFile', sheet.sourceFile) +
      field('Worksheet source URL (optional)', 'sourceUrl', sheet.sourceUrl, 'type="url"') +
      (mode === 'rs' ? field('Worksheet source description (optional)', 'sourceDescription', sheet.sourceDescription) : '') +
      '</div><p><b>Stages:</b> ' + esc(sheet.stages.map(function (stage) { return stage.label; }).join(', ')) + '</p>';
    html += sheet.entries.map(function (row, index) {
      var n = index + 1;
      function rowField(label, key, attrs) {
        return fld(label + ' ' + n, input(function (v) { row[key] = v; }, row[key], attrs || ''));
      }
      return '<div class="bordered"><h4>Worksheet row ' + n + '</h4><div class="form-grid tight">' +
        rowField('Car', 'car') + rowField('Driver', 'driver') + rowField('Co-driver', 'codriver') +
        rowField('Class', 'class') + rowField('Vehicle', 'vehicle') +
        fld('Status ' + n, select(function (v) { row.status = v; }, row.status,
          [['unreviewed', 'Not reviewed'], ['classified', 'Classified'], ['DNF', 'DNF'], ['DNS', 'DNS']])) +
        rowField('Overall position', 'pos', 'inputmode="numeric"') +
        (mode === 'rs' ? rowField('Class position', 'classPos', 'inputmode="numeric"') : '') +
        sheet.stages.map(function (stage, stageIndex) {
          return fld(esc(stage.label) + ' time ' + n, input(function (v) { row.times[stageIndex] = v; }, row.times[stageIndex])) +
            fld(esc(stage.label) + ' position ' + n, input(function (v) { row.stagePos[stageIndex] = v; }, row.stagePos[stageIndex], 'inputmode="numeric"'));
        }).join('') + rowField('Penalty', 'penalty') + rowField('Total', 'total') +
        '</div><div class="actions">' + btn(function () {
          if (!window.confirm('Remove this private worksheet row?')) return;
          sheet.entries.splice(index, 1); render();
        }, 'Remove worksheet row ' + n, 'tiny ghost') + '</div></div>';
    }).join('');
    html += '<div class="actions">' + btn(function () {
      sheet.entries.push({ car: '', driver: '', codriver: '', class: '', vehicle: '', status: 'unreviewed',
        pos: '', classPos: '', times: sheet.stages.map(function () { return ''; }),
        stagePos: sheet.stages.map(function () { return ''; }), penalty: '', total: '' });
      render();
    }, 'Add worksheet row', 'tiny', 'id="addWorksheetRow"') +
    btn(function () {
      var result = AI.acceptPreparationWorksheet(workingDocs(), A.year, mode, targetId);
      if (!window.confirm('I reviewed the complete classification, including each crew, status, stage time, total and position. Stage it for the normal Review & publish workflow? The private worksheet will be retained.')) return;
      if (mode === 'nr') {
        putDoc(roundPath(A.year, targetId), result);
        calRound(targetId).results = true;
      } else {
        var s = season(), data = rallyeSportData(s);
        s.rallyesport = data; data.results.push(result);
      }
      toast('Classification staged; review it and its points before publishing. The private worksheet is retained.', 'good');
      render();
    }, 'Review and stage classification', 'primary', 'id="stagePreparationWorksheet"') + '</div></div>';
    return html;
  }
  function viewResults(id) {
    var s = season(), cal = (s && s.rounds) || [];
    var html = pageHead(A.year + ' · results', 'Results', 'Enter each round from its official classification PDF. Copy the text out of the PDF and paste it in, or type and correct it in the table. Never use live timing.');
    html += preparationComparison('nr');
    if (!cal.length) return html + '<div class="card empty"><h2>No rounds on the ' + A.year + ' calendar yet</h2><p><a class="btn primary" href="#/events">Add events &amp; rounds</a></p></div>';
    if (!id || !calRound(id)) id = (cal.filter(function (r) { return !r.results; })[0] || cal[cal.length - 1]).id;
    var meta = calRound(id), ev = eventById(meta.eventId) || { name: meta.eventId };
    html += '<div class="round-switch">' + cal.map(function (r, i) {
      var e = eventById(r.eventId) || {};
      return '<a href="#/results/' + r.id + '" class="' + (r.id === id ? 'on' : '') + '">' + (r.results ? '<i class="dot ok"></i>' : '<i class="dot"></i>') + 'R' + (i + 1) + ' ' + esc(e.short || r.eventId) + '</a>';
    }).join('') + '</div>';
    var raw = rawRound(id);
    html += '<div class="round-title"><h2>Round ' + roundNo(id) + ' · ' + esc(ev.name) + '</h2><span class="muted">' + esc(meta.day) + (meta.date ? ' · ' + esc(meta.date) : '') + ' · file ' + esc(id) + '.json</span></div>';
    html += preparationWorksheetEditor('nr', id, !!raw || !!meta.results);
    html += importPanel(id, !raw);
    if (!raw) {
      html += '<div class="card empty"><h3>No results for this round yet</h3><p>Paste the text from the official PDF above, or start with an empty table and type the results in.</p>' +
        btn(function () { putDoc(roundPath(A.year, id), { id: id, title: '', status: 'Final Official Classification', stages: ['SS1', 'SS2', 'SS3', 'SS4', 'SS5', 'SS6'], notes: [], source: { file: '', url: (ev.links && ev.links.results) || '' }, entries: [] }); meta.results = true; addRow(rawRound(id)); render(); }, 'Start with an empty table', '', 'id="blankBtn"') + '</div>';
      return html;
    }
    ensureArrays(raw);
    var linked = ((s.rallyesport && s.rallyesport.results) || []).filter(function (result) {
      return result.nrRoundId === id && result.timingCalculation && result.timingCalculation.linked;
    });
    var protectedTiming = linked.length > 0 || !!raw.timingSource;
    var timingKey = A.year + ':' + id;
    function beginTiming() {
      if (protectedTiming && !A.nrTimingDrafts[timingKey]) A.nrTimingDrafts[timingKey] = { base: clone(raw) };
    }
    function applyStages() {
      var value = A.nrStageInputs[timingKey];
      if (value === undefined) return;
      var next = words(value.toUpperCase()), old = raw.stages.slice(), previous = -1;
      if (!next.length || next.some(function (stage) {
        var index = old.indexOf(stage), invalid = index < 0 || index <= previous;
        previous = index; return invalid;
      })) throw new Error('For a linked result, keep at least one existing stage in its original order. Adding or renaming stages needs a separate review.');
      var removed = old.filter(function (stage) { return next.indexOf(stage) < 0; });
      if (removed.length && !window.confirm('Remove these cancelled stages from the NR and linked RS calculations: ' + removed.join(', ') +
        '? Their original observations will be retained when you review the correction.')) return;
      if (removed.length) {
        beginTiming();
        raw.entries.forEach(function (entry) {
          var times = entry.times.slice(), positions = entry.stagePos.slice();
          entry.times = next.map(function (stage) { return times[old.indexOf(stage)]; });
          entry.stagePos = next.map(function (stage) { return positions[old.indexOf(stage)]; });
        });
        raw.stages = next;
      }
      delete A.nrStageInputs[timingKey]; render();
    }
    function reviewTiming() {
      if (A.nrStageInputs[timingKey] !== undefined) throw new Error('Apply or discard the pending stage list first.');
      var draft = A.nrTimingDrafts[timingKey];
      if (!draft) throw new Error('Change an NR stage time, penalty, status or stage selection first.');
      var reason = A.timingReasonDrafts[timingKey];
      if (!reason || !reason.trim()) throw new Error('Record a reason for the NR timing correction first.');
      if (linked.some(function (result) { return !!A.rsTimingDrafts[A.year + ':' + result.id]; }))
        throw new Error('Review or discard the linked RS penalty draft before reviewing the NR correction.');
      var nrPreview = E.correctNrTiming(draft.base, raw);
      if (nrPreview.issues.length) throw new Error(nrPreview.issues.map(function (issue) { return issue.msg; }).join('\n'));
      var rsPreviews = linked.map(function (result) {
        var cancelled = result.timingCalculation.linked.stages.filter(function (stage) {
          return nrPreview.result.stages.indexOf(stage.nrStage) < 0;
        }).map(function (stage) { return stage.nrStage; });
        var preview = E.syncLinkedRallyeSportTiming(result, nrPreview.result, peopleDoc(), { cancelledNrStages: cancelled });
        if (preview.issues.length) throw new Error(preview.issues.map(function (issue) { return issue.msg; }).join('\n'));
        return { before: result, after: preview.result };
      });
      function affected(before, after, label) {
        return after.entries.filter(function (entry) {
          var prior = before.entries.filter(function (row) { return String(row.car) === String(entry.car); })[0];
          return prior && (entry.total !== prior.total || entry.pos !== prior.pos || entry.classPos !== prior.classPos);
        }).map(function (entry) {
          var prior = before.entries.filter(function (row) { return String(row.car) === String(entry.car); })[0];
          return label + ' car ' + entry.car + ': ' + (prior.total || '—') + ' → ' + (entry.total || '—') +
            ', position ' + (prior.pos || '—') + ' → ' + (entry.pos || '—');
        });
      }
      var summary = affected(draft.base, nrPreview.result, 'NR');
      rsPreviews.forEach(function (preview) { summary = summary.concat(affected(preview.before, preview.after, 'RS')); });
      var removed = draft.base.stages.filter(function (stage) { return nrPreview.result.stages.indexOf(stage) < 0; });
      if (!window.confirm('Review the NR correction and linked RS impact:\n\n' +
        (removed.length ? 'Cancelled stages: ' + removed.join(', ') + '\n\n' : '') +
        (summary.slice(0, 12).join('\n') || 'No overall totals or positions changed.') +
        (summary.length > 12 ? '\n...and ' + (summary.length - 12) + ' more affected rows.' : '') +
        '\n\nOriginal observations are retained. Changed classifications become provisional, previous finality reviews are cleared and the NR MSA comparison is unconfirmed. Review points before publishing.\n\nApply to the working copy?')) return;
      recordTimingReason(reason);
      putDoc(roundPath(A.year, id), nrPreview.result);
      rsPreviews.forEach(function (preview) {
        var index = s.rallyesport.results.indexOf(preview.before);
        s.rallyesport.results[index] = preview.after;
        if (JSON.stringify(preview.before) !== JSON.stringify(preview.after)) {
          delete A.finalityDrafts[A.year + ':rs:' + preview.before.id];
          delete A.rsClassOrderDrafts[A.year + ':' + preview.before.id];
        }
      });
      if (s.msa) s.msa.confirmedRounds = (s.msa.confirmedRounds || []).filter(function (roundId) { return roundId !== id; });
      delete A.nrTimingDrafts[timingKey]; delete A.finalityDrafts[A.year + ':nr:' + id];
      delete A.timingReasonDrafts[timingKey];
      toast('NR and linked RS corrections applied to the working copy. Review points and finality before publishing.', 'good');
      render();
    }
    html += peopleList();
    var msa = s.msa || (s.msa = { label: '', url: '', generated: '', confirmedRounds: [] });
    if (!msa.confirmedRounds) msa.confirmedRounds = [];
    var src = raw.source || (raw.source = { file: '', url: '' });
    html += '<div class="card"><h3>Sheet details</h3><div class="form-grid">' +
      fld('Title on the sheet', input(function (v) { raw.title = v; }, raw.title), '', 'span2') +
      fld('Sheet status', input(function (v) { raw.status = v; }, raw.status, 'list="dl-status"'), 'As printed, e.g. “Final Official Classification”. A status containing “Provisional” is flagged on the site.') +
      fld('Stages', input(function (v) {
        if (protectedTiming) {
          if (v === raw.stages.join(', ')) delete A.nrStageInputs[timingKey]; else A.nrStageInputs[timingKey] = v;
        } else { raw.stages = words(v.toUpperCase()); ensureArrays(raw); }
      }, A.nrStageInputs[timingKey] !== undefined ? A.nrStageInputs[timingKey] : (raw.stages || []).join(', '),
        (protectedTiming ? '' : 'data-rerender ') + 'spellcheck="false" id="fStages"'), 'Stage names in order, separated by commas (e.g. SS1, SS3, SS4 if SS2 was cancelled).') +
      (protectedTiming ? '<div class="fld"><span class="fl">Reviewed timing stages</span><div class="actions">' +
        btn(applyStages, 'Apply stage list', 'tiny', 'id="nrApplyStages"') +
        btn(function () { delete A.nrStageInputs[timingKey]; render(); }, 'Discard stage-list input', 'tiny ghost') +
        '</div><small>Removing a stage retains the other stages by name; review the NR and linked RS impact below.</small></div>' : '') +
      fld('Results page', input(function (v) { src.url = v; }, src.url, 'type="url" placeholder="https://"'), 'Where the PDF was published (e.g. the event\'s results page).') +
      fld('PDF file name', input(function (v) { src.file = v; }, src.file), 'The name of the official PDF, for the record. Keep the PDF itself in the private project archive.') +
      fld('Notes shown with this round', area(function (v) { raw.notes = lines(v); }, (raw.notes || []).join('\n'), 'rows="3"'), 'One per line — for example remarks printed on the sheet.', 'span2') +
      '<div class="fld span2">' + check(function (v) { var i = msa.confirmedRounds.indexOf(id); if (v && i < 0) msa.confirmedRounds.push(id); if (!v && i >= 0) msa.confirmedRounds.splice(i, 1); }, msa.confirmedRounds.indexOf(id) >= 0, 'Points for this round match the published MSA standings') + '<small>Tick once MSA\'s standings include this round and agree. Unticked rounds show as “points calculated”.</small></div>' +
      '</div><datalist id="dl-status"><option value="Final Official Classification"><option value="Provisional Official Classification"></datalist></div>';
    html += currentFinalityControl(raw, 'nr');
    html += '<div class="card" id="valCard"><h3>Checks</h3><div id="val"></div></div>';
    if (protectedTiming) html += '<div class="card"><h3>Reviewed timing corrections</h3><p class="small">Change NR stage times, penalties or status above, or remove cancelled stages. Review recalculated NR and linked RS results together before publishing. RS penalties, classes and statuses remain independent.</p>' +
      fld('Reason for NR timing correction', input(function (value) { A.timingReasonDrafts[timingKey] = value; },
        A.timingReasonDrafts[timingKey] || '', 'maxlength="150" id="nrTimingReason"')) + '<div class="actions">' +
      btn(reviewTiming, 'Review NR and linked RS corrections', 'primary', 'id="nrTimingReview"') +
      btn(function () {
        if (!A.nrTimingDrafts[timingKey] && A.nrStageInputs[timingKey] === undefined) return;
        if (!window.confirm('Discard all changes made to this NR classification since the timing correction began? Other working documents are unchanged.')) return;
        if (A.nrTimingDrafts[timingKey]) putDoc(roundPath(A.year, id), A.nrTimingDrafts[timingKey].base);
        delete A.nrTimingDrafts[timingKey]; delete A.nrStageInputs[timingKey]; render();
      }, 'Discard NR timing draft', 'ghost') + '</div></div>';
    html += resultsGrid(raw, protectedTiming, beginTiming);
    html += extraStartsCard(raw);
    html += '<div class="card"><div class="card-head"><h3>Points preview</h3><span class="small muted">Computed exactly as the public site will, including unpublished changes</span></div><div id="pts"></div></div>';
    html += '<div class="card danger"><h3>Remove this round\'s results</h3><p class="small">Takes the round off the standings and graphs when you publish. The calendar entry stays.</p>' +
      btn(function () { if (A.nrTimingDrafts[timingKey] || A.nrStageInputs[timingKey] !== undefined) throw new Error('Review or discard the timing draft first.'); if (!window.confirm('Remove the ' + id + ' results? (Nothing changes on the site until you publish.)')) return; dropDoc(roundPath(A.year, id)); meta.results = false; var i = msa.confirmedRounds.indexOf(id); if (i >= 0) msa.confirmedRounds.splice(i, 1); render(); }, 'Remove results', 'bad') + '</div>';
    liveRefresh = function () { refreshResults(id); };
    return html;
  }
  function addRow(raw) {
    var n = (raw.stages || []).length, cl = (raw.entries || []).filter(function (e) { return e.status === 'classified'; }).length;
    raw.entries.push({ status: 'classified', pos: cl + 1, car: '', driver: '', codriver: '', 'class': '', vehicle: '', stages: n, times: new Array(n).fill(null), stagePos: new Array(n).fill(null), pen: null, total: null });
  }
  function resultsGrid(raw, linked, beginTiming) {
    var S = raw.stages || [];
    var head = '<tr><th>#</th><th>Status</th><th class="num">Pos</th><th>Car</th><th>Driver</th><th>Co-driver</th><th>Class</th><th>Vehicle</th><th class="num" title="Stages completed">Stg</th>' +
      S.map(function (s) { return '<th class="num">' + esc(s) + '<br><small>time · pos</small></th>'; }).join('') + '<th>Penalty</th><th>Total</th><th></th></tr>';
    var body = raw.entries.map(function (e, i) {
      var more = A.open[i];
      var flags = (e.credit || e.scoredClass || (e.notes && e.notes.length) || e.skipSumCheck) ? ' has-more' : '';
      var row = '<tr data-row="' + i + '"><td class="num muted">' + (i + 1) + '</td>' +
        '<td>' + select(function (v) { if (linked) beginTiming(); e.status = v; if (v !== 'classified') { e.pos = null; e.total = null; } render(); }, e.status || 'classified', STATUS) + '</td>' +
        '<td>' + input(function (v) { e.pos = numOrNull(v); }, e.pos, 'class="w3" inputmode="numeric"' + (e.status !== 'classified' ? ' disabled' : linked ? ' readonly' : '')) + '</td>' +
        '<td>' + input(function (v) { e.car = v.trim(); }, e.car, 'class="w4"') + '</td>' +
        '<td>' + input(function (v) { e.driver = v; }, e.driver, 'class="wn" list="dl-people"') + '</td>' +
        '<td>' + input(function (v) { e.codriver = v; }, e.codriver, 'class="wn" list="dl-people"') + '</td>' +
        '<td>' + select(function (v) { e['class'] = v; }, e['class'], classOpts('—')) + '</td>' +
        '<td>' + input(function (v) { e.vehicle = v; }, e.vehicle, 'class="wv"') + '</td>' +
        '<td>' + input(function (v) { e.stages = numOrNull(v); }, e.stages, 'class="w3" inputmode="numeric"' + (linked ? ' readonly' : '')) + '</td>' +
        S.map(function (s, k) {
          return '<td class="stc">' + input(function (v) { if (linked) beginTiming(); e.times[k] = strOrNull(v); }, e.times[k], 'class="wt" placeholder="m:ss.s" spellcheck="false" aria-label="Car ' + esc(e.car) + ' ' + esc(s) + ' time"') + input(function (v) { e.stagePos[k] = numOrNull(v); }, e.stagePos[k], 'class="w2" inputmode="numeric" title="Stage position"') + '</td>';
        }).join('') +
        '<td>' + input(function (v) { if (linked) beginTiming(); e.pen = strOrNull(v); }, e.pen, 'class="wt" placeholder="0:00"') + '</td>' +
        '<td>' + input(function (v) { e.total = strOrNull(v); }, e.total, 'class="wh" placeholder="h:mm:ss.s"' + (e.status !== 'classified' ? ' disabled' : linked ? ' readonly' : '')) + '</td>' +
        '<td class="nowrap">' + btn(function () { A.open[i] = !A.open[i]; render(); }, more ? 'Less' : 'More', 'tiny' + flags, 'title="Points credit, scored class and notes"') + btn(function () { raw.entries.splice(i, 1); A.open = {}; render(); }, '✕', 'tiny ghost', 'title="Delete this row" aria-label="Delete row ' + (i + 1) + '"') + '</td></tr>';
      if (more) {
        var cr = e.credit || {};
        var setCredit = function (k, v) { var c = e.credit || {}; if (v === '' || v === false || v == null) delete c[k]; else c[k] = v; if (Object.keys(c).length) e.credit = c; else delete e.credit; };
        row += '<tr class="more-row"><td></td><td colspan="' + (11 + S.length) + '"><div class="form-grid tight">' +
          fld('Scored class', select(function (v) { if (v) e.scoredClass = v; else delete e.scoredClass; }, e.scoredClass || '', classOpts('Automatic')), 'Normally automatic: the competitor\'s season class (Competitors) or the class printed on the sheet.') +
          fld('Points go to driver', input(function (v) { setCredit('driver', v.trim()); }, cr.driver, 'list="dl-people" placeholder="as printed"'), 'Only if the championship credits someone other than the printed driver.') +
          fld('Points go to co-driver', input(function (v) { setCredit('codriver', v.trim()); }, cr.codriver, 'list="dl-people" placeholder="as printed"')) +
          '<div class="fld">' + check(function (v) { setCredit('noCodriver', v); }, cr.noCodriver, 'Don\'t count a co-driver start') + '</div>' +
          fld('Why (shown on the site)', input(function (v) { setCredit('why', v.trim()); }, cr.why), '', 'span2') +
          fld('Notes for this car', area(function (v) { var l = lines(v); if (l.length) e.notes = l; else delete e.notes; }, (e.notes || []).join('\n'), 'rows="2"'), 'One per line.', 'span2') +
          '<div class="fld span2">' + check(function (v) { if (v) e.skipSumCheck = true; else delete e.skipSumCheck; }, e.skipSumCheck, 'The total is printed this way on the sheet even though the stage times don\'t add up to it') + '</div>' +
          '</div></td></tr>';
      }
      return row;
    }).join('');
    return '<div class="card grid-card"><div class="card-head"><h3>Classification (' + raw.entries.length + ' rows)</h3><span class="small muted">Times as printed: m:ss.s for stages, h:mm:ss.s for totals. Leave a stage empty if the crew didn\'t complete it.</span></div>' +
      '<div class="table-wrap"><table class="data edit"><thead>' + head + '</thead><tbody>' + body + '</tbody></table></div>' +
      '<div class="actions">' + btn(function () { addRow(raw); render(); }, '+ Add a row', '', 'id="addRowBtn"') + btn(function () { sortRows(raw); render(); }, 'Sort: classified by position, then DNF and DNS') + '</div></div>';
  }
  function sortRows(raw) {
    var rank = { classified: 0, DNF: 1, DNS: 2 };
    raw.entries.sort(function (a, b) { var ra = rank[a.status] || 0, rb = rank[b.status] || 0; if (ra !== rb) return ra - rb; if (ra === 0) return (a.pos || 999) - (b.pos || 999); return (b.stages || 0) - (a.stages || 0); });
    A.open = {};
  }
  function extraStartsCard(raw) {
    var xs = raw.extraStarts || [];
    return '<details class="card"' + (xs.length ? ' open' : '') + '><summary><h3>Starts recorded by MSA but missing from the sheet (' + xs.length + ')</h3></summary><p class="small muted">Rare. Use only when the MSA standings count a start for a crew that isn\'t on this round\'s official sheet; it scores 0 points but counts as a start.</p>' +
      xs.map(function (x, i) {
        return '<div class="form-grid tight bordered">' + fld('Car', input(function (v) { x.car = v; }, x.car)) + fld('Driver', input(function (v) { x.driver = v; }, x.driver, 'list="dl-people"')) + fld('Co-driver', input(function (v) { x.codriver = v; }, x.codriver, 'list="dl-people"')) +
          fld('Class', select(function (v) { x['class'] = v; }, x['class'], classOpts('—'))) + fld('Note (shown on the site)', input(function (v) { x.note = v; }, x.note), '', 'span2') +
          '<div class="fld">' + btn(function () { xs.splice(i, 1); if (!xs.length) delete raw.extraStarts; render(); }, 'Remove', 'tiny ghost') + '</div></div>';
      }).join('') + '<div class="actions">' + btn(function () { raw.extraStarts = xs; xs.push({ car: '', driver: '', codriver: '', 'class': '', note: '' }); render(); }, '+ Add a start') + '</div></details>';
  }
  function refreshResults(id) {
    var raw = rawRound(id); if (!raw) return;
    var val = document.getElementById('val'), pts = document.getElementById('pts');
    var iss = E.validateRound(raw, { people: peopleDoc() });
    Array.prototype.forEach.call(document.querySelectorAll('tr[data-row]'), function (tr) { tr.classList.remove('row-error', 'row-warn'); });
    iss.forEach(function (x) { if (x.row == null) return; var tr = document.querySelector('tr[data-row="' + x.row + '"]'); if (tr) tr.classList.add(x.level === 'error' ? 'row-error' : x.level === 'warn' ? 'row-warn' : 'row-info'); });
    if (val) {
      var order = { error: 0, warn: 1, info: 2 };
      iss.sort(function (a, b) { return order[a.level] - order[b.level]; });
      val.innerHTML = iss.length ? '<ul class="issues">' + iss.map(function (x) { return '<li class="' + x.level + '"><b>' + (x.level === 'error' ? 'Error' : x.level === 'warn' ? 'Check' : 'Note') + '</b> ' + esc(x.msg) + '</li>'; }).join('') + '</ul>' : '<p class="ok-line">Everything adds up: positions, totals and stage times are consistent.</p>';
    }
    if (pts) {
      if (AI.nrRulesReviewRequired(season())) {
        pts.innerHTML = '<p class="bad-line">NR points are unavailable until this season’s rules match a supported and reviewed profile.</p>';
        return;
      }
      var m; try { m = model(); } catch (e) { pts.innerHTML = '<p class="bad-line">Points can\'t be worked out yet: ' + esc(e.message) + '</p>'; return; }
      var r = m && m.rounds.filter(function (x) { return x.id === id; })[0];
      if (!r) { pts.innerHTML = '<p class="muted">No results.</p>'; return; }
      var ents = r.entries.slice().sort(function (a, b) { var ra = a.status === 'classified' ? 0 : a.status === 'DNF' ? 1 : 2, rb = b.status === 'classified' ? 0 : b.status === 'DNF' ? 1 : 2; return ra - rb || (a.pos || 0) - (b.pos || 0); });
      pts.innerHTML = '<div class="table-wrap"><table class="data mini"><thead><tr><th class="num">Pos</th><th>Car</th><th>Points to (driver / co-driver)</th><th>Scored class</th><th class="num">Class pos</th><th class="num">Overall</th><th class="num">Class</th><th class="num">Total</th></tr></thead><tbody>' +
        ents.map(function (e) {
          return '<tr><td class="num">' + (e.status === 'classified' ? e.pos : e.status) + '</td><td>' + esc(e.car) + '</td><td>' + esc(e.champDriver) + ' / ' + (e.noCreditCodriver ? '<span class="muted">no co-driver start</span>' : esc(e.champCodriver)) + '</td><td><span class="cls ' + esc(e.cls) + '">' + esc(e.cls) + '</span>' + (e.cls !== e.printedClass ? ' <span class="small muted">(sheet ' + esc(e.printedClass) + ')</span>' : '') + '</td><td class="num">' + (e.classPos || '') + '</td>' +
            '<td class="num">' + (e.points ? e.points.overall : '–') + '</td><td class="num">' + (e.points ? e.points.cls : '–') + '</td><td class="num"><b>' + (e.points ? e.points.total : '–') + '</b></td></tr>';
        }).join('') + '</tbody></table></div>';
    }
  }
  function importPanel(id, open) {
    var st = A.imp && A.imp.id === id ? A.imp : (A.imp = { id: id, kind: 'pdf', text: '', res: null });
    var raw0 = rawRound(id);
    function read(text) {
      if (!String(text || '').trim()) throw new Error('Paste the text first.');
      var res = st.kind === 'pdf' ? E.parseClassificationText(text, { people: peopleDoc() }) : E.parseSpreadsheet(text);
      if (res.error) throw new Error(res.error);
      if (!res.entries || !res.entries.length) throw new Error('No result rows were found. Check you copied the whole sheet, or use the spreadsheet template.');
      st.res = res; render();
    }
    var html = '<details class="card imp"' + (open || st.res ? ' open' : '') + '><summary><h3>' + (open ? 'Import the official results' : 'Replace with an import') + '</h3></summary>' +
      '<p class="small muted">Nothing is saved by importing. The rows go into the table below, every row is checked, and nothing reaches the website until you publish.</p>' +
      '<div class="seg" role="tablist">' + btn(function () { st.kind = 'pdf'; st.res = null; render(); }, 'Text copied from the PDF', st.kind === 'pdf' ? 'on' : '') + btn(function () { st.kind = 'sheet'; st.res = null; render(); }, 'Spreadsheet (any sheet, including scans)', st.kind === 'sheet' ? 'on' : '') + '</div>';
    if (st.kind === 'pdf') {
      html += '<ol class="steps"><li>Open the official classification PDF in Chrome or Edge.</li><li>Press <kbd>Ctrl</kbd>+<kbd>A</kbd> then <kbd>Ctrl</kbd>+<kbd>C</kbd> to copy all its text.</li><li>Paste it below and choose <b>Read the results</b>.</li></ol>' +
        '<p class="small muted">Works for the two official layouts used in 2026 (the nrcsa.co.za results system and RallyScoring). Any other layout is refused, never guessed. Scanned or photographed sheets have no text: use the spreadsheet option or type into the table.</p>';
    } else {
      html += '<ol class="steps"><li>' + btn(function () {
          var stages = (raw0 && raw0.stages && raw0.stages.length) ? raw0.stages : null;
          download('results-template-' + A.year + '-' + id + '.csv', E.spreadsheetTemplate(stages));
        }, 'Download a template for this round', 'tiny', 'id="tplBtn"') + ' and open it in Excel. ' + (raw0 && raw0.stages && raw0.stages.length ? 'It has a column for each of this round\'s stages.' : 'It has six stage columns: rename them to match the sheet (SS1, SS3…) and delete the ones you don\'t need.') + '</li>' +
        '<li>Before typing, select all the cells and set them to <b>Text</b> (Home → Number format → Text), so Excel doesn\'t change times such as 7:41.5.</li>' +
        '<li>Type one row per car, exactly as printed. <b>Status</b> is Classified, DNF or DNS. Leave a stage empty if the car has no time for it.</li>' +
        '<li>Select the filled cells including the header row, copy, and paste them below. Or save as CSV and choose the file.</li></ol>';
    }
    html += area(function (v) { st.text = v; }, st.text, 'rows="7" class="mono" spellcheck="false" placeholder="Paste here…" id="impText"') +
      '<div class="actions">' + btn(function () { read(st.text); }, 'Read the results', 'primary', 'id="impRead"') +
      (st.kind === 'sheet' ? fileIn(async function (files) { st.text = await files[0].text(); read(st.text); }, '.csv,.tsv,.txt,text/csv,text/plain', 'Choose a CSV file') : '') + '</div>';
    if (st.res) {
      var r = st.res, S = r.stages || [];
      var count = { classified: 0, DNF: 0, DNS: 0 }; r.entries.forEach(function (e) { count[e.status] = (count[e.status] || 0) + 1; });
      var sums = E.sumReport({ stages: S, entries: r.entries.map(cleanEntry) });
      var idx = E.peopleIndex(peopleDoc()), fresh = {};
      r.entries.forEach(function (e) { [e.driver, e.codriver].forEach(function (n) { if (E.normName(n) && !idx.resolve(n).known) fresh[E.normName(n)] = E.similarNames(n, peopleDoc()); }); });
      var notes = (r.warnings || []).map(function (w) { return ['warn', w]; });
      notes.unshift(sums.mismatched.length ? ['error', sums.mismatched.length + ' classified row' + (sums.mismatched.length > 1 ? 's don\'t' : ' doesn\'t') + ' add up (car ' + sums.mismatched.join(', ') + '): stage times + penalty differ from the total. Compare those rows with the PDF after importing.'] :
        ['ok', sums.matched + ' of ' + sums.classified + ' classified rows add up exactly (stage times + penalty = official total).' + (sums.unchecked.length ? ' Not checkable (missing times): car ' + sums.unchecked.join(', ') + '.' : '')]);
      Object.keys(fresh).forEach(function (n) { notes.push(fresh[n].length ? ['warn', 'New name "' + n + '" looks like existing competitor "' + fresh[n][0] + '". If it\'s the same person, add it under Competitors → ' + fresh[n][0] + ' → Also printed as.'] : ['info', 'New competitor: ' + n + '.']); });
      html += '<div class="imp-result"><p><b>Found ' + r.entries.length + ' rows</b> (' + count.classified + ' classified, ' + count.DNF + ' DNF, ' + count.DNS + ' DNS)' + (r.format ? ' · ' + esc(r.format) + (r.format === 'Spreadsheet' ? '' : ' layout') : '') + ' · stages: ' + esc(S.join(', ')) +
        (r.title ? '<br><span class="small muted">' + esc(r.title) + (r.status ? ' — ' + esc(r.status) : '') + '</span>' : '') + '</p>' +
        '<ul class="issues">' + notes.map(function (n) { var lv = n[0] === 'ok' ? 'info ok' : n[0]; return '<li class="' + lv + '"><b>' + (n[0] === 'ok' ? 'Adds up' : n[0] === 'error' ? 'Error' : n[0] === 'warn' ? 'Check' : 'Note') + '</b> ' + esc(n[1]) + '</li>'; }).join('') + '</ul>' +
        '<div class="table-wrap"><table class="data mini"><thead><tr><th class="num">Pos</th><th>Car</th><th>Driver</th><th>Co-driver</th><th>Class</th><th>Stage times</th><th>Total</th></tr></thead><tbody>' +
        r.entries.slice(0, 80).map(function (e) { return '<tr' + (sums.mismatched.indexOf(String(e.car)) >= 0 ? ' class="row-error"' : '') + '><td class="num">' + (e.status === 'classified' ? esc(e.pos) : esc(e.status)) + '</td><td>' + esc(e.car) + '</td><td>' + esc(e.driver) + '</td><td>' + esc(e.codriver) + '</td><td>' + esc(e['class']) + '</td><td class="mono small">' + esc((e.times || []).map(function (t) { return t || '—'; }).join('  ')) + '</td><td class="mono">' + esc(e.total || '') + '</td></tr>'; }).join('') +
        '</tbody></table></div><div class="actions">' + btn(function () { applyImport(id, r); A.imp = null; toast('Results imported. Review the checks below, then publish.', 'good'); render(); }, raw0 ? 'Replace this round\'s results with these ' + r.entries.length + ' rows' : 'Use these ' + r.entries.length + ' rows', 'primary', 'id="impApply"') + btn(function () { st.res = null; render(); }, 'Cancel') + '</div></div>';
    }
    return html + '</details>';
  }
  function applyImport(id, res) {
    if (pendingTiming()) throw new Error('Review or discard the pending timing correction before replacing results.');
    var meta = calRound(id), old = rawRound(id) || {}, ev = eventById(meta.eventId) || {};
    if (old.timingSource || ((season().rallyesport || {}).results || []).some(function (result) { return result.nrRoundId === id; }))
      throw new Error('This NR classification retains original timing or supplies an RS result. Use reviewed timing corrections; replacement imports are not supported for it.');
    var byCar = {}; (old.entries || []).forEach(function (e) { byCar[e.car] = e; });
    var entries = res.entries.map(function (e) {
      var n = cleanEntry(e), o = byCar[n.car];
      if (o) ['credit', 'scoredClass', 'notes', 'skipSumCheck'].forEach(function (k) { if (o[k] != null) n[k] = clone(o[k]); });
      return n;
    });
    var raw = { id: id, title: res.title || old.title || '', status: res.status || old.status || '', stages: res.stages && res.stages.length ? res.stages : (old.stages || []), notes: old.notes || [],
      source: old.source || { file: '', url: (ev.links && ev.links.results) || '' }, entries: entries };
    if (old.extraStarts) raw.extraStarts = old.extraStarts;
    ensureArrays(raw);
    if (E.finalityDowngrade(old, raw, 'nr')) throw new Error('A provisional sheet cannot replace an already-final classification.');
    var msa = season().msa;
    if (msa && E.sourceFinality(old, 'nr') === 'provisional' && E.sourceFinality(raw, 'nr') === 'final' &&
      !AI.keepNrComparisonOnFinalReplacement(old, raw)) {
      msa.confirmedRounds = (msa.confirmedRounds || []).filter(function (roundId) { return roundId !== id; });
    }
    putDoc(roundPath(A.year, id), raw); meta.results = true; A.open = {};
  }

  /* ------------------------------------------------------------------ events & calendar */
  var LINKS = [['results', 'Official results page'], ['entryList', 'Entry list'], ['srs', 'Supplementary regulations'], ['noticeboard', 'Noticeboard (Sportity)'], ['spectatorGuide', 'Spectator guide']];
  function viewEvents() {
    var s = season(); s.events = s.events || []; s.rounds = s.rounds || [];
    var html = pageHead(A.year + ' · calendar', 'Events &amp; calendar', 'An event is one rally weekend; each day that has its own Northern Regions classification is a round. Rounds are numbered in calendar order.');
    html += '<div class="section"><div class="section-head"><h2>Events</h2></div>';
    html += s.events.map(function (ev, i) {
      ev.links = ev.links || {};
      var used = s.rounds.some(function (r) { return r.eventId === ev.id; });
      return '<div class="card"><div class="card-head"><h3>' + esc(ev.name || 'New event') + '</h3><span class="small muted">id: ' + esc(ev.id) + '</span></div><div class="form-grid">' +
        fld('Name', input(function (v) { ev.name = v; }, ev.name), '', 'span2') + fld('Short name', input(function (v) { ev.short = v; }, ev.short), 'Used on buttons and tables, e.g. “Ermelo”.') +
        fld('Dates', input(function (v) { ev.dates = v; }, ev.dates, 'placeholder="21–22 August ' + A.year + '"')) + fld('Venue', input(function (v) { ev.venue = v; }, ev.venue)) +
        fld('Surface', select(function (v) { ev.surface = v; }, ev.surface || '', [['', '—'], ['Gravel', 'Gravel'], ['Tarmac', 'Tarmac'], ['Mixed', 'Mixed']])) +
        LINKS.map(function (l) { return fld(l[1], input(function (v) { if (v.trim()) ev.links[l[0]] = v.trim(); else delete ev.links[l[0]]; }, ev.links[l[0]], 'type="url" placeholder="https://"')); }).join('') +
        '</div>' + entryListEditor(s, ev) + nationalEntryEditor(s, ev) + '<div class="actions">' + (used ? '<span class="small muted">Remove its rounds first to delete this event.</span>' : btn(function () { if (window.confirm('Delete ' + (ev.name || 'this event') + '?')) { s.events.splice(i, 1); render(); } }, 'Delete event', 'tiny ghost')) + '</div></div>';
    }).join('');
    var ne = A.newEvent || (A.newEvent = { name: '' });
    html += '<div class="card add-card"><div class="form-grid">' + fld('New event name', input(function (v) { ne.name = v; }, ne.name, 'placeholder="e.g. TRAC N4 Rally" id="neName"'), '', 'span2') + '<div class="fld">' +
      btn(function () {
        if (!ne.name.trim()) throw new Error('Type the event name first.');
        var taken = {}; s.events.forEach(function (e) { taken[e.id] = 1; });
        s.events.push({ id: uniqueId(E.slug(ne.name), taken), name: ne.name.trim(), short: ne.name.trim().replace(/\s+Rally$/i, ''), dates: '', venue: '', surface: 'Gravel', links: {} });
        A.newEvent = null; render();
      }, '+ Add event', 'primary', 'id="neBtn"') + '</div></div></div></div>';
    html += '<div class="section"><div class="section-head"><h2>Rounds</h2></div>';
    if (!s.events.length) html += '<div class="card empty">Add an event first.</div>';
    else {
      html += '<div class="table-wrap"><table class="data edit"><thead><tr><th>Round</th><th>File</th><th>Event</th><th>Day</th><th>Date</th><th>Results</th><th></th></tr></thead><tbody>' +
        s.rounds.map(function (r, i) {
          return '<tr><td><b>R' + (i + 1) + '</b></td><td class="mono small">' + esc(r.id) + '</td><td>' + select(function (v) { r.eventId = v; }, r.eventId, s.events.map(function (e) { return [e.id, e.name]; })) + '</td>' +
            '<td>' + input(function (v) { r.day = v; }, r.day, 'list="dl-days" class="wv"') + '</td><td>' + input(function (v) { r.date = v; }, r.date, 'type="date"') + '</td>' +
            '<td>' + (r.results ? '<a href="#/results/' + r.id + '">✓ Edit</a>' : '<a href="#/results/' + r.id + '">Add</a>') + '</td>' +
            '<td>' + (r.results ? '' : btn(function () { if (window.confirm('Remove round R' + (i + 1) + ' from the calendar?')) { s.rounds.splice(i, 1); render(); } }, '✕', 'tiny ghost', 'aria-label="Remove round"')) + '</td></tr>';
        }).join('') + '</tbody></table></div><datalist id="dl-days"><option value="One-day event"><option value="Day 1 (Friday)"><option value="Day 2 (Saturday)"></datalist>';
      var nr = A.newRound || (A.newRound = { eventId: s.events[s.events.length - 1].id, day: 'Day 1 (Friday)', date: '' });
      html += '<div class="card add-card"><div class="form-grid">' + fld('Event', select(function (v) { nr.eventId = v; }, nr.eventId, s.events.map(function (e) { return [e.id, e.name]; }))) +
        fld('Day', input(function (v) { nr.day = v; }, nr.day, 'list="dl-days"')) + fld('Date', input(function (v) { nr.date = v; }, nr.date, 'type="date"')) + '<div class="fld">' +
        btn(function () {
          var max = 0; s.rounds.forEach(function (r) { var n = +String(r.id).replace(/\D/g, ''); if (n > max) max = n; });
          s.rounds.push({ id: 'R' + (max + 1), eventId: nr.eventId, day: nr.day, date: nr.date });
          A.newRound = { eventId: nr.eventId, day: /Day 1/.test(nr.day) ? 'Day 2 (Saturday)' : nr.day, date: '' }; render();
        }, '+ Add round', 'primary', 'id="nrBtn"') + '</div></div><p class="small muted">New rounds go to the end of the calendar. Add them in date order.</p></div>';
    }
    return html + '</div>';
  }

  function nationalEntryEditor(s, ev) {
    if (s.year !== 2026) return '';
    var catalogue = s.nrNationalEntries, list = catalogue && catalogue.events.filter(function (x) { return x.eventId === ev.id; })[0];
    if (!list) return '<div class="actions">' + btn(function () {
      s.nrNationalEntries = s.nrNationalEntries || { year: 2026, events: [] };
      s.nrNationalEntries.events.push({ eventId: ev.id, noticeboardUrl: ev.links.noticeboard || '',
        sourceUrl: '', sourceSha256: '', entries: [] });
      render();
    }, 'Add national entry review', 'tiny') + '</div>';
    var currentModel = model(), valid = E.nrNationalEntryReviewAccepted(currentModel, list, true);
    var choices = [['', 'Choose a competitor']].concat(peopleDoc().people.map(function (p) { return [p.id, p.name]; }));
    return '<details class="entry-editor"><summary>National entry review · ' + list.entries.length + ' crews</summary>' +
      '<p class="small muted">Display-only, not an eligibility or scoring decision. Verify the linked Sportity noticeboard, exact PDF and SHA-256, each national entry and both stable crew identities against the same-event NR classifications. Changed source, crews, results or round order require a new review. Round 1 and RS are excluded.</p>' +
      '<p class="small">' + (valid ? 'Review matches the current source and classifications.' : 'Review is missing or stale; publication is blocked.') + '</p><div class="form-grid">' +
      fld('Linked event noticeboard', input(function (v) { list.noticeboardUrl = v.trim(); }, list.noticeboardUrl, 'type="url"')) +
      fld('Sportity entry-list PDF URL', input(function (v) { list.sourceUrl = v.trim(); }, list.sourceUrl, 'type="url"')) +
      fld('Entry-list PDF SHA-256', input(function (v) { list.sourceSha256 = v.trim(); }, list.sourceSha256)) + '</div>' +
      list.entries.map(function (row, index) {
        return '<div class="card"><div class="form-grid">' +
          fld('National entry car', input(function (v) { row.car = v.trim(); }, row.car)) +
          fld('Driver identity', select(function (v) { row.driverId = v; }, row.driverId, choices)) +
          fld('Co-driver identity', select(function (v) { row.codriverId = v; }, row.codriverId, choices)) +
          fld('National entry class', select(function (v) { row.nationalClass = v; }, row.nationalClass,
            [['', 'Choose class'], ['NRC1', 'NRC1'], ['NRC2', 'NRC2'], ['NRC3', 'NRC3'], ['NRC4', 'NRC4']])) +
          '</div>' + btn(function () { list.entries.splice(index, 1); render(); }, 'Remove crew', 'tiny ghost') + '</div>';
      }).join('') +
      '<div class="actions">' + btn(function () { list.entries.push({ car: '', driverId: '', codriverId: '', nationalClass: '' }); render(); }, '+ Add national crew', 'tiny') +
      btn(function () {
        var evidence = window.prompt('Record the private source and identity reconciliation evidence for this exact review:');
        if (evidence == null) return;
        var draft = clone(s), target = draft.nrNationalEntries.events.filter(function (x) { return x.eventId === ev.id; })[0];
        target.review = { version: 1, reviewed: true, digest: E.nrNationalEntryReviewDigest(currentModel, target), evidence: evidence };
        var rounds = {}; (draft.rounds || []).forEach(function (r) { var raw = rawRound(r.id); if (r.results && raw) rounds[r.id] = raw; });
        var issues = E.validateNrNationalEntries(draft, rounds, peopleDoc());
        if (issues.length) throw new Error(issues.map(function (i) { return i.msg; }).join(' '));
        var notices = E.nrNationalEntryDiagnostics(currentModel, { year: 2026, events: [target] });
        var summary = notices.map(function (n) {
          return 'R' + n.roundNumber + ' car ' + n.car + ' ' + n.role + ' ' + n.printedClass + ' / ' + n.nationalClass;
        });
        if (!window.confirm('Confirm the source and exact crew identities have been reviewed? This does not change results or points. Current notices: ' +
          (summary.length ? summary.join('; ') : 'none') + '.')) return;
        list.review = target.review; render();
      }, 'Review current source and classifications', 'tiny') +
      btn(function () { if (window.confirm('Remove this national entry review from the draft?')) {
        s.nrNationalEntries.events = s.nrNationalEntries.events.filter(function (x) { return x !== list; });
        if (!s.nrNationalEntries.events.length) delete s.nrNationalEntries;
        render();
      } }, 'Remove review', 'tiny ghost') + '</div></details>';
  }

  /* ------------------------------------------------------------------ competitors */
  function rsEntryListEditor(data, event) {
    var list = (data.entryLists || []).filter(function (row) { return row.eventId === event.id; })[0];
    if (!list) return '<p>Publish entries independently of the official classification. No NR entries are copied.</p>' + btn(function () {
      data.entryLists = data.entryLists || [];
      data.entryLists.push({ eventId: event.id, complete: false,
        source: { title: '', date: new Date().toISOString().slice(0, 10), url: '' }, entries: [] });
      render();
    }, 'Add RS entry list');
    var choices = [['', 'Not supplied']].concat(peopleDoc().people.map(function (person) { return [person.id, person.name]; }));
    return '<p class="small muted">Public sporting data only. Entered class is not a scoring decision. No membership, national entry or legacy non-scoring register is consulted. RS0 requires a separate event-only result review; do not infer it from entry evidence. Choose verified stable profiles; add a genuinely new person in Competitors first. Empty car, co-driver, vehicle or class means not supplied.</p><div class="form-grid">' +
      fld('RS entry source title', input(function (v) { list.source.title = v.trim(); }, list.source.title, 'maxlength="200"'), 'Public title only; no private paths, contact or licence details.') +
      fld('RS entry source date', input(function (v) { list.source.date = v; }, list.source.date, 'type="date"')) +
      fld('RS entry source URL (optional)', input(function (v) { list.source.url = v.trim(); }, list.source.url, 'type="url" maxlength="2000"')) +
      '<div class="fld span3">' + check(function (v) { list.complete = v; }, list.complete, 'Complete RS list as at source date') + '</div></div>' +
      list.entries.map(function (entry, i) {
        return '<div class="card rs-received-entry"><h4>Received crew ' + (i + 1) + '</h4><div class="form-grid">' +
          fld('Received car number', input(function (v) { entry.car = v.trim(); }, entry.car, 'maxlength="8"')) +
          fld('Received driver', select(function (v) { entry.driverId = v; }, entry.driverId, choices, 'aria-label="Received driver"')) +
          fld('Received co-driver', select(function (v) { entry.codriverId = v; }, entry.codriverId, choices, 'aria-label="Received co-driver"')) +
          fld('Received vehicle', input(function (v) { entry.vehicle = v.trim(); }, entry.vehicle, 'maxlength="200"')) +
          fld('Entered class (not scoring)', input(function (v) { entry.enteredClass = E.normClass(v); }, entry.enteredClass, 'maxlength="32"')) +
          '</div>' + btn(function () {
            if (window.confirm('Remove this received crew from the draft? Published entry evidence is removed only after review and publication.')) {
              list.entries.splice(i, 1); render();
            }
          }, 'Remove received crew', 'tiny ghost') + '</div>';
      }).join('') + '<div class="actions">' + btn(function () {
        list.entries.push({ car: '', driverId: '', codriverId: '', vehicle: '', enteredClass: '' }); render();
      }, '+ Add received crew', 'tiny') + btn(function () {
        if (window.confirm('Remove this RS entry list? Review the evidence loss before publishing.')) {
          data.entryLists = data.entryLists.filter(function (row) { return row !== list; }); render();
        }
      }, 'Remove RS entry list', 'tiny ghost') + '</div>';
  }
  function entryListEditor(s, ev) {
    var list = (s.entryLists || []).filter(function (l) { return l.eventId === ev.id; })[0];
    if (!list) return '<div class="actions">' + btn(function () {
      s.entryLists = s.entryLists || [];
      s.entryLists.push({ eventId: ev.id, roundIds: [], complete: false,
        source: { file: '', url: ev.links.entryList || '', date: new Date().toISOString().slice(0, 10), locator: '' }, entries: [] });
      render();
    }, 'Note an official entry list', 'tiny') + '</div>';
    var rounds = s.rounds.filter(function (r) { return r.eventId === ev.id; });
    function scope(value) {
      return rounds.map(function (r) { return check(function (v) {
        var i = value.indexOf(r.id); if (v && i < 0) value.push(r.id); else if (!v && i >= 0) value.splice(i, 1);
      }, value.indexOf(r.id) >= 0, r.id + ' · ' + r.day); }).join('');
    }
    return '<details class="entry-editor"><summary>Entry evidence · ' + list.entries.length + ' crews</summary><p class="small muted">Entry only, never a start or points. Leave round selections empty for event-only evidence. Only select days the source explicitly covers; absence from results does not prove DNS. Resolve alternate spellings in Competitors before publishing.</p><div class="form-grid">' +
      fld('Entry-list file / title', input(function (v) { list.source.file = v; }, list.source.file)) +
      fld('Entry-list URL', input(function (v) { list.source.url = v; }, list.source.url, 'type="url"')) +
      fld('Source date / retrieved', input(function (v) { list.source.date = v; }, list.source.date, 'type="date"')) +
      fld('Coverage / exclusions / locator', input(function (v) { list.source.locator = v; }, list.source.locator), 'Record supported NR field and any national/club exclusions.', 'span3') +
      '<div class="fld span3">' + check(function (v) { list.complete = v; }, list.complete, 'Complete supported NR entry-list coverage') + scope(list.roundIds) + '</div></div>' +
      list.entries.map(function (e, i) {
        return '<div class="card"><div class="form-grid">' +
          fld('Entry car', input(function (v) { e.car = v; }, e.car)) +
          fld('Entry driver', input(function (v) { e.driver = v; }, e.driver)) +
          fld('Entry co-driver', input(function (v) { e.codriver = v; }, e.codriver)) +
          fld('Printed entry class', input(function (v) { e['class'] = E.normClass(v); }, e['class'])) +
          fld('Entry vehicle', input(function (v) { e.vehicle = v; }, e.vehicle)) +
          fld('Entry status', select(function (v) { e.status = v; }, e.status, [['entered', 'Entered (start unknown)'], ['DNS', 'Official DNS'], ['withdrawn', 'Official withdrawal']])) +
          fld('Official status evidence', input(function (v) { e.statusEvidence = v; }, e.statusEvidence), 'Required for DNS or withdrawal.') +
          fld('NR membership and day evidence', input(function (v) { e.participationEvidence = v; }, e.participationEvidence)) +
          fld('Entry row locator', input(function (v) { e.locator = v; }, e.locator)) +
          '<div class="fld span3">' + scope(e.roundIds) + '</div></div>' +
          btn(function () { if (window.confirm('Remove this saved entry evidence from the draft?')) { list.entries.splice(i, 1); render(); } }, 'Remove entry', 'tiny ghost') + '</div>';
      }).join('') + '<div class="actions">' +
      btn(function () { list.entries.push({ car: '', driver: '', codriver: '', 'class': '', vehicle: '', roundIds: [],
        status: 'entered', statusEvidence: '', participationEvidence: '', locator: '' }); render(); }, '+ Add entered crew', 'tiny') +
      btn(function () { if (window.confirm('Remove this event entry list? Its evidence will be removed only after publishing.')) {
        s.entryLists = s.entryLists.filter(function (l) { return l !== list; }); render();
      } }, 'Remove entry list', 'tiny ghost') + '</div></details>';
  }
  function appearances() {
    var out = {};
    years().forEach(function (y) {
      var m; try { m = model(y); } catch (e) { return; }
      if (!m) return;
      m.people.forEach(function (p) { (out[p.id] = out[p.id] || []).push({ year: y, apps: p.apps, entries: p.entries }); });
    });
    return out;
  }
  function membershipRecord(id) {
    var doc = getDoc(MEMBERSHIP_NUMBERS) || MI.emptyNumbers();
    return doc.people[id] || {};
  }
  function hasPrivateMembershipNumbers() {
    var doc = getDoc(MEMBERSHIP_NUMBERS);
    return !!(doc && doc.people && Object.keys(doc.people).some(function (id) {
      var record = doc.people[id];
      return record && (record.msaNumber || Array.isArray(record.rsNumbers) && record.rsNumbers.length);
    }));
  }
  function hasMembershipNumbers(id) {
    var record = membershipRecord(id);
    return !!(record.msaNumber || Array.isArray(record.rsNumbers) && record.rsNumbers.length);
  }
  function setMembershipNumber(id, field, value) {
    var doc = getDoc(MEMBERSHIP_NUMBERS), next = doc ? clone(doc) : MI.emptyNumbers();
    var record = Object.assign({}, next.people[id] || {});
    if (field === 'msaNumber') {
      value = String(value == null ? '' : value).trim();
      if (value) record.msaNumber = value; else delete record.msaNumber;
    } else {
      var values = String(value == null ? '' : value).split(/[\n,;]+/).map(function (item) { return item.trim(); })
        .filter(function (item) { return !!item; });
      if (values.length) record.rsNumbers = values; else delete record.rsNumbers;
    }
    if (record.msaNumber || record.rsNumbers && record.rsNumbers.length) next.people[id] = record;
    else delete next.people[id];
    if (doc || Object.keys(next.people).length) putDoc(MEMBERSHIP_NUMBERS, next);
  }
  function viewCompetitors() {
    var doc = peopleDoc(), apps = appearances(), unknown = legacyUnknownNames();
    var html = pageHead('All seasons', 'Competitors', 'One profile per person, shared by every season. Names on the official sheets are matched to a profile by its name or any of its “also printed as” spellings.',
      '<div class="actions">' + btn(function () {
        var n = window.prompt('Full name of the new competitor'); if (!n || !n.trim()) return;
        var taken = {}; doc.people.forEach(function (p) { taken[p.id] = 1; });
        var id = uniqueId(E.slug(n), taken); doc.people.push({ id: id, name: n.trim(), aliases: [], bio: '', photo: '', links: {} });
        doc.people.sort(function (a, b) { return a.name.localeCompare(b.name); }); go('#/competitor/' + id);
      }, '+ Add competitor', 'primary') + '</div>');
    html += entryIdentityNotice();
    if (unknown.length) html += '<div class="callout"><div><b>' + unknown.length + ' classification-only name' + (unknown.length === 1 ? '' : 's') + ' not in the list yet:</b> ' + esc(unknown.join(', ')) + '. These legacy result names are added automatically when you publish. If one is another spelling of an existing competitor, open that competitor and add it under “also printed as”. ' + btn(function () { addPeople(unknown); render(); }, 'Add them now', 'tiny') + '</div></div>';
    html += '<div class="filters"><label class="sr-only" for="pSearch">Search competitors</label><input id="pSearch" class="search" type="search" placeholder="Search names…" autocomplete="off" data-k="' + K(function (v) {
      v = v.trim().toLowerCase(); Array.prototype.forEach.call(document.querySelectorAll('#pTable tbody tr'), function (tr) { tr.hidden = !!v && tr.getAttribute('data-s').indexOf(v) < 0; });
    }) + '"></div>';
    html += '<div class="table-wrap"><table class="data" id="pTable"><thead><tr><th>Name</th><th>Also printed as</th><th class="num">Starts listed</th><th>Seasons</th><th>Profile</th></tr></thead><tbody>' +
      doc.people.map(function (p) {
        var a = apps[p.id] || [], n = 0; a.forEach(function (s) { n += s.apps.filter(function (app) { return app.credited && app.status !== 'DNS'; }).length; });
        var prof = [p.photo ? 'photo' : '', p.bio ? 'bio' : '', p.links && Object.keys(p.links).length ? 'links' : ''].filter(Boolean).join(', ');
        return '<tr data-s="' + esc((p.name + ' ' + (p.aliases || []).join(' ')).toLowerCase()) + '"><td><a href="#/competitor/' + encodeURIComponent(p.id) + '"><b>' + esc(p.name) + '</b></a></td><td class="small">' + esc((p.aliases || []).join(', ')) + '</td><td class="num">' + n + '</td><td>' + a.map(function (s) { return s.year; }).join(', ') + '</td><td class="small muted">' + (prof || '—') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
    return html;
  }
  var SOCIALS = [['instagram', 'Instagram'], ['facebook', 'Facebook'], ['youtube', 'YouTube'], ['tiktok', 'TikTok'], ['x', 'X'], ['website', 'Website']];
  function viewCompetitor(id) {
    var doc = peopleDoc(), p = doc.people.filter(function (x) { return x.id === id; })[0];
    if (!p) return '<div class="card empty"><h2>Competitor not found</h2><p><a href="#/competitors">Back to competitors</a></p></div>';
    p.aliases = p.aliases || []; p.links = p.links || {};
    var s = season(); s.classMap = s.classMap || { drivers: {}, codrivers: {} }; s.classMap.drivers = s.classMap.drivers || {}; s.classMap.codrivers = s.classMap.codrivers || {};
    var apps = appearances()[id] || [];
    var bin = A.bins[photoPath(id)], photoSrc = '';
    if (bin && !bin.deleted) photoSrc = 'data:image/jpeg;base64,' + bin.b64;
    else if (/^db:/.test(p.photo || '')) {
      var pid = p.photo.slice(3);
      if (A.photoCache[pid]) photoSrc = 'data:image/jpeg;base64,' + A.photoCache[pid];
      else if (A.photoCache[pid] === undefined) photoB64(pid).then(function (b) { if (b && route().view === 'competitor') render(); });
    } else if (/^https:/.test(p.photo || '')) photoSrc = p.photo;
    var html = '<p class="crumbs"><a href="#/competitors">← Competitors</a></p>' + pageHead('Competitor · id ' + esc(id), esc(p.name), 'The id stays the same if you rename someone, so links to their profile keep working.');
    html += '<div class="grid grid-2 top"><div class="card"><h3>Profile</h3><div class="form-grid one">' +
      fld('Name shown on the site', input(function (v) { p.name = v; }, p.name)) +
      fld('Also printed as', area(function (v) { p.aliases = lines(v); }, p.aliases.join('\n'), 'rows="3"'), 'Other spellings used on official sheets, one per line, such as initials or an alternative surname spelling. Results printed with these names count for this person.') +
      fld('Short bio', area(function (v) { p.bio = v.trim(); }, p.bio, 'rows="4" maxlength="700"'), 'A few lines: car, club, years rallying. Only publish what the competitor is happy to share.') +
      '</div></div><div class="card"><h3>Photo</h3><div class="photo-edit">' + (photoSrc ? '<img src="' + esc(photoSrc) + '" alt="">' : '<div class="avatar ph">' + esc(p.name.split(' ').map(function (w) { return w[0]; }).slice(0, 2).join('')) + '</div>') +
      '<div>' + fileIn(async function (files) {
        var b64 = await imageToJpegB64(files[0], 640); A.bins[photoPath(id)] = { b64: b64, deleted: false }; p.photo = 'db:' + id; render(); toast('Photo added (resized to 640 px). It\'s uploaded when you publish.', 'good');
      }, 'image/*', p.photo ? 'Replace photo' : 'Upload photo') + (p.photo ? btn(function () { if (/^db:/.test(p.photo)) stageRemove(photoPath(p.photo.slice(3))); p.photo = ''; render(); }, 'Remove', 'tiny ghost') : '') +
      '<p class="small muted">Use a photo you have permission to publish. It is resized in your browser before uploading.</p></div></div>' +
      '<h3 style="margin-top:16px">Links</h3><div class="form-grid">' + SOCIALS.map(function (sx) { return fld(sx[1], input(function (v) { if (v.trim()) p.links[sx[0]] = v.trim(); else delete p.links[sx[0]]; }, p.links[sx[0]], 'type="url" placeholder="https://"')); }).join('') + '</div></div></div>';
    var memberNumbers = membershipRecord(id);
    html += '<div class="card"><h3>2026 membership numbers (admin-only)</h3><p class="small muted">Stored separately from public profiles and joined only by this stable competitor ID. These values do not determine eligibility or scoring.</p><div class="form-grid">' +
      fld('MSA number', input(function (value) { setMembershipNumber(id, 'msaNumber', value); }, memberNumbers.msaNumber || '',
        'inputmode="numeric" maxlength="32" autocomplete="off"'), 'Keep the source value as text so leading zeroes are preserved.') +
      fld('RS numbers', area(function (value) { setMembershipNumber(id, 'rsNumbers', value); }, (memberNumbers.rsNumbers || []).join('\n'),
        'rows="3" maxlength="400" autocomplete="off"'), 'One number per line. This separate admin-only record is protected from older admin clients that do not know this schema.') +
      '</div></div>';
    html += '<div class="card"><h3>' + A.year + ' class</h3><p class="small muted" style="margin-top:4px">The class this person is scored in for the whole ' + A.year + ' season. Leave on “as printed” to use the class on each sheet. Set it when the sheet and the championship disagree.</p><div class="form-grid">' +
      fld('As a driver', select(function (v) { if (v) s.classMap.drivers[id] = v; else delete s.classMap.drivers[id]; }, s.classMap.drivers[id] || '', classOpts('As printed on each sheet'))) +
      fld('As a co-driver', select(function (v) { if (v) s.classMap.codrivers[id] = v; else delete s.classMap.codrivers[id]; }, s.classMap.codrivers[id] || '', classOpts('Same as their driver'))) + '</div></div>';
    html += '<div class="card"><h3>Results listed</h3>' + (apps.length ? apps.map(function (sx) {
      return '<p class="small"><b>' + sx.year + ':</b> ' + sx.apps.map(function (a) { return esc(a.r) + ' car ' + esc(a.car) + ' (' + (a.status === 'classified' ? 'P' + a.pos : esc(a.status)) + (a.pts != null ? ', ' + a.pts + ' pts' : '') + ')'; }).join(' · ') + '</p>';
    }).join('') : '<p class="muted">None yet.</p>') + '</div>';
    var others = doc.people.filter(function (x) { return x.id !== id; });
    var mg = A.merge && A.merge.id === id ? A.merge : (A.merge = { id: id, other: '' });
    html += '<div class="card"><h3>Merge a duplicate into ' + esc(p.name) + '</h3><p class="small muted">If the same person has two profiles (two spellings), merge the other one into this one. Its name and spellings become “also printed as” names here and the other profile is removed.</p><div class="form-grid">' +
      fld('Duplicate profile', select(function (v) { mg.other = v; }, mg.other, [['', 'Choose…']].concat(others.map(function (x) { return [x.id, x.name]; })))) + '<div class="fld">' +
      btn(function () {
        var o = doc.people.filter(function (x) { return x.id === mg.other; })[0]; if (!o) throw new Error('Choose the duplicate profile first.');
        var currentNumbers = getDoc(MEMBERSHIP_NUMBERS), mergedNumbers = MI.mergeProfileIdentifiers(currentNumbers || MI.emptyNumbers(), id, o.id);
        var membershipMoves = [];
        years().forEach(function (y) {
          var se = season(y), rs = se && se.rallyesport, review = rs && rs.membershipReview;
          if (!review) return;
          if (typeof review !== 'object' || Array.isArray(review) || !review.people ||
            typeof review.people !== 'object' || Array.isArray(review.people)) {
            throw new Error('The saved RallyeSport membership review is malformed. Repair it before merging profiles.');
          }
          var oldDecision = review.people[o.id], targetDecision = review.people[id];
          if (oldDecision && targetDecision && JSON.stringify(oldDecision) !== JSON.stringify(targetDecision)) {
            throw new Error('The profiles have conflicting RallyeSport membership decisions. Resolve them before merging.');
          }
          if (oldDecision) membershipMoves.push({ review: review, oldDecision: oldDecision });
        });
        if (!window.confirm('Merge ' + o.name + ' into ' + p.name + '?')) return;
        if (currentNumbers || Object.keys(mergedNumbers.people).length) putDoc(MEMBERSHIP_NUMBERS, mergedNumbers);
        [o.name].concat(o.aliases || []).forEach(function (n) { if (n !== p.name && p.aliases.indexOf(n) < 0) p.aliases.push(n); });
        if (!p.bio && o.bio) p.bio = o.bio; if (!p.photo && o.photo) p.photo = o.photo;
        Object.keys(o.links || {}).forEach(function (k) { if (!p.links[k]) p.links[k] = o.links[k]; });
        years().forEach(function (y) {
          var se = season(y); if (!se) return;
          if (se.classMap) ['drivers', 'codrivers'].forEach(function (k) {
            var cm = se.classMap[k] || {};
            if (cm[o.id] && !cm[id]) cm[id] = cm[o.id];
            delete cm[o.id];
          });
          if (se.rallyesport) {
            var rs = se.rallyesport;
            (rs.entryLists || []).forEach(function (list) {
              list.entries.forEach(function (entry) {
                if (entry.driverId === o.id) entry.driverId = id;
                if (entry.codriverId === o.id) entry.codriverId = id;
              });
            });
            if (rs.membershipReview && rs.membershipReview.people) {
              if (!rs.membershipReview.people[id] && rs.membershipReview.people[o.id]) {
                rs.membershipReview.people[id] = membershipMoves.filter(function (move) { return move.review === rs.membershipReview; })[0].oldDecision;
              }
              delete rs.membershipReview.people[o.id];
            }
            (rs.results || []).forEach(function (result) {
              (result.entries || []).forEach(function (entry) {
                var identity = entry.identityReview;
                if (!identity) return;
                if (identity.driverId === o.id) identity.driverId = id;
                if (identity.codriverId === o.id) identity.codriverId = id;
              });
            });
            if (Array.isArray(rs.nonScoringPeople)) {
              var people = rs.nonScoringPeople, oldIndex = people.indexOf(o.id);
              if (oldIndex >= 0) {
                if (people.indexOf(id) < 0) people.push(id);
                rs.nonScoringPeople = people.filter(function (personId) { return personId !== o.id; });
              }
            }
          }
        });
        doc.people.splice(doc.people.indexOf(o), 1); A.merge = null; toast('Merged. Publish to make it live.', 'good'); render();
      }, 'Merge') + '</div></div></div>';
    var privateNumbers = hasMembershipNumbers(id);
    html += '<div class="card danger"><h3>Delete profile</h3><p class="small">' + (privateNumbers ?
      'This competitor has private membership numbers. Merge them into a verified profile before deleting; the values cannot be discarded here.' :
      apps.length ? 'This person appears in results, so their profile would simply be re-created from the sheets. Merge instead if it\'s a duplicate.' : 'Removes the profile.') + '</p>' +
      (apps.length || privateNumbers ? '' : btn(function () { if (!window.confirm('Delete ' + p.name + '?')) return; doc.people.splice(doc.people.indexOf(p), 1); if (/^db:/.test(p.photo || '')) stageRemove(photoPath(p.photo.slice(3))); go('#/competitors'); }, 'Delete', 'bad')) + '</div>';
    return html;
  }

  /* ------------------------------------------------------------------ season settings */
  function listEditor(arr, fields, addLabel, blank) {
    return arr.map(function (item, i) {
      return '<div class="form-grid tight bordered">' + fields.map(function (f) { return f(item, i); }).join('') + '<div class="fld">' + btn(function () { arr.splice(i, 1); render(); }, 'Remove', 'tiny ghost') + '</div></div>';
    }).join('') + '<div class="actions">' + btn(function () { arr.push(blank()); render(); }, addLabel) + '</div>';
  }
  function rallyeSportData(s) {
    var data = s.rallyesport || { events: [], results: [] };
    if (!Array.isArray(data.events) || !Array.isArray(data.results) ||
      data.nonScoringPeople != null && !Array.isArray(data.nonScoringPeople)) {
      throw new Error('RallyeSport data is malformed. Review the saved season document before editing; unsupported fields are not normalized automatically.');
    }
    return data;
  }
  function copyReviewedRsTimes(result, y) {
    if (!result.nrRoundId) throw new Error('Choose an explicitly linked NR round first.');
    var nr = rawRound(result.nrRoundId, y);
    if (!nr) throw new Error('The linked NR round has no source-backed results.');
    if (!(result.entries || []).length) throw new Error('Add RS classification rows before copying times.');
    var preview = E.copyReviewedRallyeSportTimes(result, nr, peopleDoc()), report = preview.report;
    function examples(items, render) { return items.slice(0, 5).map(render).join('; ') + (items.length > 5 ? '; and ' + (items.length - 5) + ' more' : ''); }
    var message = 'Review mapped NR times before applying this independent RS snapshot.\n\n' +
      'New blank RS times to copy: ' + report.copied.filter(function (item) { return !item.unchanged; }).length +
      '\nAlready identical: ' + report.copied.filter(function (item) { return item.unchanged; }).length +
      '\nConflicting existing RS times (left unchanged): ' + report.conflicts.length +
      '\nMissing mapped NR observations (left unchanged): ' + report.missing.length +
      '\nUnmatched RS-only/unresolved crews (preserved): ' + report.unmatched.length +
      '\nNR DNS rows skipped: ' + report.skippedDns.length;
    if (report.conflicts.length) message += '\n\nConflicts: ' + examples(report.conflicts, function (item) {
      return 'car ' + item.car + ' ' + item.stage + ' RS=' + item.rsValue + ', NR=' + item.nrValue;
    });
    if (report.missing.length) message += '\n\nMissing: ' + examples(report.missing, function (item) { return 'car ' + item.car + ' ' + item.stage; });
    if (report.unmatched.length) message += '\n\nUnmatched: ' + examples(report.unmatched, function (item) { return 'car ' + item.car + ' (' + item.reason + ')'; });
    message += '\n\nApply only new values into blank RS cells? Existing RS evidence and all RS status/class/order/penalty/points remain unchanged.';
    if (!window.confirm(message)) return;
    result.entries = preview.entries;
    var added = report.copied.filter(function (item) { return !item.unchanged; }).length;
    toast(added ? 'Copied ' + added + ' reviewed blank RS stage value(s); existing conflicts were preserved.' :
      'No RS times changed; conflicts, missing values and unmatched rows were preserved.', added ? 'good' : 'warn');
  }
  function rsNav(items, selected, label) {
    return '<nav class="rs-work-nav" aria-label="' + esc(label) + '">' + items.map(function (item) {
      return '<a href="' + item[0] + '"' + (item[2] === selected ? ' class="on" aria-current="page"' : '') + '>' + esc(item[1]) + '</a>';
    }).join('') + '</nav>';
  }
  function rsPane(id, selected, title) {
    return '<section class="rs-pane" aria-label="' + esc(title) + '"' + (id === selected ? '' : ' hidden') + '>';
  }
  ROOT.addEventListener('toggle', function (ev) {
    var id = ev.target.getAttribute && ev.target.getAttribute('data-rs-disclosure');
    if (id) A.open[id] = ev.target.open;
  }, true);
  function filterRsMembers(query) {
    A.rsMemberQuery = query;
    var needle = query.trim().toLowerCase(), count = 0;
    ROOT.querySelectorAll('[data-rs-person]').forEach(function (item) {
      item.hidden = item.getAttribute('data-rs-person').indexOf(needle) < 0;
      if (!item.hidden && item.classList.contains('rs-member')) count++;
    });
    var status = document.getElementById('rsMemberSearchStatus');
    if (status) status.textContent = count + ' matching profiles';
  }
  ROOT.addEventListener('input', function (ev) { if (ev.target.id === 'rsMemberSearch') filterRsMembers(ev.target.value); });
  function viewRallyeSport() {
    var s = season(), data = rallyeSportData(s), built = model(A.year), scoring = built.rallyesport.scoring;
    var r = route(), section = ['events', 'setup', 'eligibility', 'checks'].indexOf(r.a) >= 0 ? r.a : 'events';
    var entryPolicy = E.rallyeSportEntryPolicy(data);
    var pane = ['event', 'entries', 'source', 'stages', 'rows', 'preview'].indexOf(r.c) >= 0 ? r.c : 'event';
    var review = data.membershipReview && typeof data.membershipReview === 'object' && !Array.isArray(data.membershipReview) ?
      data.membershipReview : { sourceDate: '2026-11-09', reviewed: false, evidence: '', people: {} };
    var reviewPeople = review.people && typeof review.people === 'object' && !Array.isArray(review.people) ? review.people : {};
    var html = pageHead(A.year + ' · independent competition', 'RallyeSport', 'One task at a time. Edits stay in your working draft across these sections until Review & publish.');
    html += preparationComparison('rs');
    html += rsNav([['#/rallyesport/events', 'Events & results', 'events'], ['#/rallyesport/setup', 'Season setup', 'setup'],
      ['#/rallyesport/eligibility', 'People & eligibility', 'eligibility'], ['#/rallyesport/checks', 'Scoring checks', 'checks']], section, 'RallyeSport workspace');
    html += '<div class="rs-context"><span><b>' + data.events.length + ' RS events</b> · Scoring: ' + esc(scoring.status) + '</span><a href="#/logic/rs/rs-scope">Explore RS processing logic</a></div>';
    if (section === 'setup' || section === 'eligibility') html += '<details class="card"><summary><b>Eligibility &amp; unresolved rule boundaries</b></summary><p>' +
      (entryPolicy ? 'The user-confirmed entry-based policy qualifies both crew roles without membership, licence, invitation or season manual exclusions. Official classified/DNF status establishes a start; eligible DNF earns zero points even without stage observations. DNS has no start or points. Only RS2/RS4 score. Printed TEST evidence is retained only with a reviewed launch-only RS0 exception. The four-round championship remains provisional; this is not a printed SSR amendment. Legacy private membership evidence is retained, not marked verified or used for scoring. ' :
        'Legacy policy: only a reviewed, person-matched 2026 membership decision can establish eligibility. Missing or ambiguous records are unverified and score as RS0, not as confirmed non-members. Drivers and co-drivers are assessed separately; an excluded person does not change their partner’s scoring order. ') +
      'Source classes, official positions, times and finish order stay unchanged. NR data and calculations are unchanged. SSR 7.5 specifies stage-time round tie-breaks, but this app does not recompute tied official positions. Finisher qualification and season tie-break order remain unresolved.</p>' +
      (A.mode === 'demo' ? '<p>Demo data is a public projection: its published scoring snapshot is removed before private validation. Member, invitation and starter-count inputs are not public, so this demo cannot reconstruct eligibility or reproduce the published scoring calculation.</p>' : '') + '</details>';
    if (section === 'setup') {
    if (A.year === 2026) html += '<div class="card"><h3>RS eligibility policy</h3><div class="form-grid">' +
      fld('Scoring policy', select(function (v) {
        s.rallyesport = data;
        if (v === 'entry-based-2026-v1') {
          if (!entryPolicy) data.eligibilityPolicy = { code: v, reviewed: true, evidence: '' };
        }
        else delete data.eligibilityPolicy;
      }, entryPolicy ? 'entry-based-2026-v1' : '',
        [['', 'Legacy reviewed membership policy'], ['entry-based-2026-v1', 'User-confirmed entry-based 2026 policy']], 'data-rerender'),
        'Changing this draft does not publish. No blanket verification or membership-map rewrite is performed.', 'span2') +
      fld('Private entry-based policy evidence', area(function (v) {
        if (data.eligibilityPolicy) data.eligibilityPolicy.evidence = v;
      }, data.eligibilityPolicy && data.eligibilityPolicy.evidence || '', 'rows="3" maxlength="1000"' + (entryPolicy ? '' : ' disabled')),
        'Record the user decision, not a claim that SSR 6.1 was amended. Required before scoring/publication.', 'span2') + '</div></div>';
    html += '<div class="card"><h3>Ruleset evidence</h3>';
    if (A.year === 2026) {
      html += '<p class="small">The supported profile is the 2026 MSA RallyeSport Association Club Standing Supplementary Regulations — Rallysprint, Version 1, issued 9 July 2026. SSR 1.2 limits it to calendar year 2026. It is not a default for other RS events or seasons.</p>' +
        '<p><a href="https://www.motorsport.co.za/wp-content/uploads/2026/07/2026-MSA-RallyeSport-Association-SSRs-V1.pdf" target="_blank" rel="noopener">Open official SSR PDF ↗</a></p>' +
        btn(function () {
          s.rallyesport = data;
          data.ruleset = { code: 'clubman-sprint-2026-v1', year: 2026, title: '2026 MSA RallyeSport Association Club Standing Supplementary Regulations — Rallysprint',
            version: 1, issueDate: '2026-07-09', sourceUrl: 'https://www.motorsport.co.za/wp-content/uploads/2026/07/2026-MSA-RallyeSport-Association-SSRs-V1.pdf' };
          render();
        }, data.ruleset ? 'Re-select verified 2026 SSR V1' : 'Use verified 2026 SSR V1', 'tiny');
    } else {
      html += '<p class="small">No scoring rules are configured for ' + A.year + '. Do not copy the 2026 profile into another year without applicable regulations.</p>';
      if (Object.prototype.hasOwnProperty.call(data, 'starterMinimumReview')) {
        html += '<div class="callout warn"><div><b>Unsupported 2026-only starter review</b><p>This review cannot configure ' + A.year + ' RS scoring. Remove it before publishing this season.</p>' +
          btn(function () {
            s.rallyesport = data;
            delete data.starterMinimumReview;
            render();
          }, 'Remove 2026-only review', 'tiny ghost') + '</div></div>';
      }
    }
    html += '</div>';
    if (A.year === 2026) {
      var starterReview = data.starterMinimumReview;
      var reviewedSix = starterReview && typeof starterReview === 'object' && starterReview.minimum === 6;
      html += '<div class="card"><h3>2026 RS event starter threshold</h3>' +
        '<p class="small">SSR 7.3 in the published 2026 SSR V1 says 15 event starters. A six-starter value is a separate user-reported review, not wording in that document; no written amendment has been supplied. This review applies only to 2026 RallyeSport and is kept as private evidence.</p>' +
        '<div class="form-grid">' +
        fld('Threshold used for RS event points', select(function (v) {
          s.rallyesport = data;
          if (v === 'six') {
            if (!reviewedSix) data.starterMinimumReview = { minimum: 6, reviewed: true, evidence: '' };
          } else delete data.starterMinimumReview;
        }, reviewedSix ? 'six' : 'ssr-v1',
          [['ssr-v1', 'Published SSR V1 baseline — 15 starters'], ['six', 'User-reported 2026 review — 6 starters']], 'data-rerender'),
          'The baseline applies when no review is recorded. Select six only with an evidence note; malformed or evidence-free reviews block scoring.', 'span2') +
        fld('Six-starter review evidence', area(function (v) {
          s.rallyesport = data;
          if (data.starterMinimumReview && typeof data.starterMinimumReview === 'object') data.starterMinimumReview.evidence = v;
        }, reviewedSix && typeof starterReview.evidence === 'string' ? starterReview.evidence : '',
          'rows="3"' + (reviewedSix ? '' : ' disabled')),
          'Record the provenance of the user-reported confirmation and state that no written amendment was supplied. Do not describe six as text of SSR V1.', 'span2') +
        '</div></div>';
    }
    }
    if (section === 'eligibility' && entryPolicy) {
      html += '<div class="card"><h3>Entry-based driver and co-driver eligibility</h3><p>Every championship entrant qualifies in RS2 or RS4. Membership, licence, invitation and legacy manual exclusions no longer remove either role or re-rank the field. Identity reviews still resolve stable profiles; unknown classes/statuses require an explicit supported decision. Official classified/DNF establishes a start; DNS excludes.</p><p>Legacy membership decisions and manual exclusions are preserved privately for recovery but are inactive under this policy. They are not verified by selecting this policy. The launch-only TEST-to-RS0 review belongs on that event’s source row, never on a person’s season record.</p></div>';
    }
    if (section === 'eligibility' && !entryPolicy) {
    html += '<div class="card"><label class="fld"><span class="fl">Find a person</span><input id="rsMemberSearch" type="search" value="' + esc(A.rsMemberQuery || '') +
      '" placeholder="Search shared profile names" aria-describedby="rsMemberSearchStatus"></label><p class="small" id="rsMemberSearchStatus" role="status"></p></div>';
    liveRefresh = function () { filterRsMembers(A.rsMemberQuery || ''); };
    if (A.year === 2026) {
      var people = peopleDoc().people.slice().sort(function (a, b) { return a.name.localeCompare(b.name); });
      var memberStatuses = [
        ['unverified', 'Unverified — pending review'],
        ['eligible', 'Eligible — complete profile and both membership fields'],
        ['non-member', 'Confirmed non-member'],
        ['missing-license', 'Licence evidence missing — not a non-member determination'],
        ['missing-membership-reference', 'Membership reference missing — not a non-member determination'],
        ['profile-incomplete', 'Profile not complete — eligibility not established']
      ];
      html += '<div class="card"><h3>2026 RS membership eligibility review</h3>' +
        '<p class="small">Review each person independently. Unknown or ambiguous evidence means unverified, not confirmed non-membership. Never enter licence/member numbers or workbook contents here.</p>' +
        '<details class="rs-help"><summary>Roster review procedure &amp; evidence requirements</summary><p class="small">Apply the reviewed 9 November 2026 roster retrospectively to all 2026 RS rounds. Mark a person eligible only when a matching Profile Complete record has both a licence number and membership reference. Active, Inactive and Invite Pending account labels do not change this rule. A qualifying complete match takes precedence over an incomplete duplicate. Unknown, unmatched or ambiguous people remain unverified. The exact user-confirmed eligibility corrections are recorded as private per-person overrides with their own provenance; do not relabel them as workbook corrections.</p></details>' +
        '<div class="form-grid">' +
        fld('Roster review date', '<input value="2026-11-09" readonly aria-label="Roster review date">', 'Source date for the privately reviewed membership sheet.') +
        fld('Review state', select(function (v) {
          data.membershipReview = review;
          review.reviewed = v === 'true';
        }, review.reviewed === true ? 'true' : 'false', [['false', 'Not confirmed'], ['true', 'Reviewed and confirmed']], 'data-rerender')) +
        fld('Private source provenance', area(function (v) {
          data.membershipReview = review;
          review.sourceDate = '2026-11-09';
          review.evidence = v;
        }, review.evidence || '', 'rows="2" maxlength="1000"'),
          'Describe the private review source without copying identifiers or workbook contents.', 'span2') +
        '</div><div class="rs-member-list">' +
        people.map(function (person) {
          var decision = reviewPeople[person.id] || { status: 'unverified', basis: 'membership-sheet' };
          return '<div class="rs-member" data-rs-person="' + esc(person.name.toLowerCase()) + '"><h4>' + esc(person.name) + '</h4><div class="form-grid tight">' + fld('Eligibility outcome',
            select(function (v) {
              data.membershipReview = review;
              review.sourceDate = '2026-11-09';
              review.people = reviewPeople;
              reviewPeople[person.id] = reviewPeople[person.id] || { basis: 'membership-sheet' };
              reviewPeople[person.id].status = v;
            }, memberStatuses.some(function (item) { return item[0] === decision.status; }) ? decision.status : 'unverified',
              memberStatuses, 'data-rerender aria-label="Membership eligibility for ' + esc(person.name) + '"')) + fld('Decision basis',
            select(function (v) {
              data.membershipReview = review;
              review.sourceDate = '2026-11-09';
              review.people = reviewPeople;
              reviewPeople[person.id] = reviewPeople[person.id] || { status: 'unverified' };
              reviewPeople[person.id].basis = v;
              if (v !== 'user-confirmed') delete reviewPeople[person.id].evidence;
            }, decision.basis === 'user-confirmed' ? 'user-confirmed' : 'membership-sheet',
              [['membership-sheet', 'Reviewed roster decision'], ['user-confirmed', 'User-confirmed override']],
              'data-rerender aria-label="Decision basis for ' + esc(person.name) + '"')) +
            fld('Private override provenance', area(function (v) {
              data.membershipReview = review;
              review.sourceDate = '2026-11-09';
              review.people = reviewPeople;
              reviewPeople[person.id] = reviewPeople[person.id] || { status: 'unverified', basis: 'user-confirmed' };
              if (reviewPeople[person.id].basis === 'user-confirmed') reviewPeople[person.id].evidence = v;
            }, decision.basis === 'user-confirmed' ? decision.evidence || '' : '',
              'rows="2" maxlength="1000" aria-label="Private override provenance for ' + esc(person.name) + '"' +
                (decision.basis === 'user-confirmed' ? '' : ' disabled'))) +
            '</div></div>';
        }).join('') + '</div>' +
        '<p class="small muted">Unlisted stable profile IDs remain unverified and non-scoring until reviewed. A manual RS exclusion below is independent and is never removed or overridden by this roster map.</p></div>';
    }
    html += '<div class="card"><h3>Manual RS scoring exclusions</h3><p class="small muted">This legacy season-scoped admin override remains independent of the membership roster. It excludes only the selected person’s RS points; it never changes NR records or the membership decision. A manual exclusion is not itself proof that a person is a non-member.</p>' +
      (peopleDoc().people.length ? '<div class="chk-row">' + peopleDoc().people.slice().sort(function (a, b) { return a.name.localeCompare(b.name); }).map(function (person) {
        return '<div class="rs-exclusion" data-rs-person="' + esc(person.name.toLowerCase()) + '">' + check(function (on) {
          s.rallyesport = data;
          data.nonScoringPeople = data.nonScoringPeople || [];
          var i = data.nonScoringPeople.indexOf(person.id);
          if (on && i < 0) data.nonScoringPeople.push(person.id);
          if (!on && i >= 0) data.nonScoringPeople.splice(i, 1);
        }, (data.nonScoringPeople || []).indexOf(person.id) >= 0, esc(person.name) + ' — Manual RS scoring exclusion', 'data-rerender') + '</div>';
      }).join('') + '</div>' : '<p class="small">Add reviewed shared identities in Competitors before scoring results.</p>') + '</div>';
    }
    if (section === 'checks') {
    var hasInvalidStarterReview = Object.prototype.hasOwnProperty.call(data, 'starterMinimumReview') && !scoring.starterMinimum;
    var starterRequirement = A.year !== 2026 ? 'no event starter minimum is configured for this year' :
      hasInvalidStarterReview ? 'a valid, evidence-backed 2026 minimum (the current review is invalid, so scoring is withheld)' :
      !scoring.starterMinimum ? 'the published SSR V1 baseline of 15, when that profile is selected' :
    (scoring.starterMinimum.minimum + ' source-backed starters overall; DNS does not count (' +
        (scoring.starterMinimum.basis === 'user-reported-review' ?
          'the six-starter value is a user-reported review, not text in SSR V1; no written amendment is supplied' :
          'the published SSR V1 baseline of 15 applies') + ')');
    html += '<div class="card"><h3>Championship scoring state</h3><p><b>' + esc(scoring.status) + '</b> — ' + esc(scoring.reason || '') + '</p><p class="small muted">Official RS event classifications remain displayable even when event scoring is blocked or the overall championship is incomplete. Event points require ' + esc(starterRequirement) + ', confirmed event applicability, ' + (entryPolicy ? 'entry-based eligibility in RS2/RS4' : 'explicit invitation status and reviewed membership eligibility') + ', and reviewed competitor identities. Explicit provisional and final classifications use the same points rules. Unclear finality or a pending-technical-check note still requires a separate evidence-backed scoring review. A user review never changes printed source wording or proves a technical check was completed. Official classified/DNF status establishes a start, regardless of missing stage observations; an eligible DNF role gets zero points. DNS has no start or points. A reviewed event total must not contradict source-status starters. Eligible event points do not establish final championship eligibility or a champion.</p></div>';
    var rsIssues = E.validateRallyeSport(data, s, Object.fromEntries((s.rounds || []).map(function (round) { return [round.id, rawRound(round.id)]; })), peopleDoc());
    html += '<div class="card"><h3>Validation before publishing</h3>' + (rsIssues.length ? aiIssues(rsIssues.map(function (issue) { return issue.msg; })) : '<p class="ok-line">No RS data validation errors.</p>') +
      '<p class="small muted">Data validation and scoring readiness are separate checks. Review &amp; publish still runs the complete dataset validation.</p></div>';
    html += '<div class="rs-event-list">' + data.events.map(function (event) {
      var score = (scoring.results || []).filter(function (row) { return row.eventId === event.id; })[0];
      return '<a class="card rs-event-link" href="#/rallyesport/events/' + encodeURIComponent(event.id) + '/preview"><b>' + esc(event.name) + '</b><span>' +
        esc(score ? score.status + ' — ' + (score.reason || 'Event points available') : 'No event score available — ' + (scoring.reason || 'Review the scoring inputs')) + '</span></a>';
    }).join('') + '</div>';
    }
    if (section !== 'events') return html;
    html += '<div class="section"><div class="section-head"><h2>Independent RS events</h2>' + btn(function () {
      s.rallyesport = data;
      var id = uniqueId('rs-event-' + A.year, Object.fromEntries(data.events.map(function (e) { return [e.id, true]; })));
      data.events.push({ id: id, name: 'New RallyeSport event', dates: '' });
      go('#/rallyesport/events/' + encodeURIComponent(id));
    }, '+ Add RS event') + '</div>';
    if (!data.events.length) html += '<div class="card empty">No RS events are recorded for this season. Adding an RS event does not require adding an NR event.</div>';
    var eventList = '<div class="rs-event-list">' + data.events.map(function (event) {
      var result = data.results.filter(function (row) { return row.eventId === event.id; })[0];
      return '<a class="card rs-event-link' + (r.b === event.id ? ' on' : '') + '" href="#/rallyesport/events/' + encodeURIComponent(event.id) + '"' +
        (r.b === event.id ? ' aria-current="page"' : '') + '><b>' + esc(event.name || event.id) + '</b><span>' +
        esc((event.countsForChampionship === false ? 'Non-scoring event · not a championship round' : event.roundNumber == null ? 'Round not assigned' : 'RS round ' + event.roundNumber) + ' · ' + (result ? result.entries.length + ' source rows' : 'No classification')) + '</span></a>';
    }).join('') + '</div>';
    if (!r.b) return html + eventList + '<p class="small muted">Choose an event to edit its evidence, stages or classification. Season-wide settings and membership reviews are in their own sections above.</p></div>';
    if (!data.events.some(function (event) { return event.id === r.b; })) return html + eventList + '<div class="card empty">This RS event is not in the selected season. Choose an event above.</div></div>';
    html += '<div class="rs-event-switch"><a href="#/rallyesport/events">All RS events</a>' +
      fld('Selected RS event', select(function (id) { go('#/rallyesport/events/' + encodeURIComponent(id) + '/' + pane); },
        r.b, data.events.map(function (event) { return [event.id, event.name || event.id]; }), 'id="rsEventSwitch"')) + '</div>';
    html += data.events.map(function (event, eventIndex) {
      if (event.id !== r.b) return '';
      var result = data.results.filter(function (r) { return r.eventId === event.id; })[0];
      if (result && result.manualTimingLink) return '<div class="card"><h3>' + esc(event.name) +
        '</h3><p>This manual classification follows its NR master. Open v2 to review the linked classification and timing changes.</p></div>';
      var nrRoundChoices = [['', 'Standalone RS event (no NR round)']].concat((s.rounds || []).map(function (round) { return [round.id, round.id + ' · ' + ((eventById(round.eventId, A.year) || {}).name || round.eventId)]; }));
      var stages = result ? result.stages || [] : [];
      var nrRaw = result && result.nrRoundId ? rawRound(result.nrRoundId, A.year) : null;
      var scoreRow = result && (scoring.results || []).filter(function (row) { return row.resultId === result.id; })[0];
      var reviewKey = A.year + ':' + (result && result.id), reviewDraft = A.rsClassOrderDrafts[reviewKey];
      var isRawTiming = !!(result && result.timingCalculation), isLinkedTiming = !!(isRawTiming && result.timingCalculation.linked);
      var manualEntry = !!(result && result.source && result.source.manualEntry === true);
      var timingDraft = A.rsTimingDrafts[reviewKey], linkDraft = A.rsLinkDrafts[reviewKey];
      function chooseNrMaster(roundId) {
        if (!roundId) { delete A.rsLinkDrafts[reviewKey]; return; }
        var master = rawRound(roundId, A.year), idx = E.peopleIndex(peopleDoc());
        A.rsLinkDrafts[reviewKey] = {
          roundId: roundId,
          stages: (result.stages || []).map(function (stage) {
            return master && (master.stages || []).indexOf(stage.label) >= 0 ? stage.label : '';
          }),
          entries: (result.entries || []).map(function (entry) {
            var identity = entry.identityReview || entry.publicIdentity || {};
            var matches = (master && master.entries || []).filter(function (row) {
              var driver = idx.resolve(row.driver), codriver = idx.resolve(row.codriver);
              return identity.driverId && driver.known && !driver.ambiguous && driver.id === identity.driverId &&
                (!!entry.codriver === !!row.codriver) && (!entry.codriver ||
                  identity.codriverId && codriver.known && !codriver.ambiguous && codriver.id === identity.codriverId);
            });
            return matches.length === 1 ? String(matches[0].car) : '';
          })
        };
      }
      function reviewNrLink() {
        if (pendingTiming()) throw new Error('Review or discard pending timing corrections before linking.');
        var draft = A.rsLinkDrafts[reviewKey], master = draft && rawRound(draft.roundId, A.year);
        if (!draft || !master) throw new Error('Choose an NR round with an existing classification.');
        var reason = A.timingReasonDrafts['link:' + reviewKey];
        if (!reason || !reason.trim()) throw new Error('Record a reason for this NR to RS link first.');
        var mapping = { confirmed: true, stages: result.stages.map(function (stage, i) {
          return { rsStageId: stage.id, nrStage: draft.stages[i] };
        }), entries: result.entries.map(function (entry, i) {
          return { rsCar: entry.car, nrCar: draft.entries[i] };
        }) };
        var preview = E.linkRallyeSportTiming(result, master, mapping, peopleDoc());
        if (preview.issues.length) throw new Error(preview.issues.map(function (issue) { return issue.msg; }).join('\n'));
        var impact = preview.result.entries.filter(function (entry, i) {
          return entry.total !== result.entries[i].total || entry.pos !== result.entries[i].pos || entry.classPos !== result.entries[i].classPos;
        }).map(function (entry) {
          var before = result.entries.filter(function (row) { return row.car === entry.car; })[0];
          return 'Car ' + entry.car + ': ' + (before.total || '—') + ' → ' + (entry.total || '—') +
            ', position ' + (before.pos || '—') + ' → ' + (entry.pos || '—');
        });
        if (!window.confirm('Confirm the displayed NR stage and crew mappings for this RS classification.\n\n' +
          (impact.slice(0, 10).join('\n') || 'No totals or positions change with this link.') +
          (impact.length > 10 ? '\n...and ' + (impact.length - 10) + ' more affected rows.' : '') +
          '\n\nOriginal RS observations remain recorded. NR supplies stage times only; RS status, class, penalties and scoring remain independent. The linked classification becomes provisional and must be reviewed before publishing.\n\nApply the link?')) return;
        recordTimingReason(reason);
        data.results[data.results.indexOf(result)] = preview.result;
        delete A.timingReasonDrafts['link:' + reviewKey];
        delete A.rsLinkDrafts[reviewKey]; delete A.rsClassOrderDrafts[reviewKey];
        delete A.finalityDrafts[A.year + ':rs:' + result.id];
        toast('Reviewed NR timing link applied to the working copy.', 'good'); render();
      }
      function setTimingDraft(rowIndex, key, value) {
        var entry = result.entries[rowIndex], draft = A.rsTimingDrafts[reviewKey];
        if (!draft) draft = A.rsTimingDrafts[reviewKey] = { baseDigest: E.rallyeSportClassOrderDigest(result), rows: {} };
        var row = draft.rows[rowIndex] || (draft.rows[rowIndex] = {});
        var original = key === 'times' ? entry.times : entry.penalty;
        if (JSON.stringify(value) === JSON.stringify(original)) delete row[key];
        else row[key] = value;
        if (!Object.keys(row).length) delete draft.rows[rowIndex];
        if (!Object.keys(draft.rows).length) delete A.rsTimingDrafts[reviewKey];
      }
      function reviewTimingDraft() {
        var draft = A.rsTimingDrafts[reviewKey];
        if (!draft) throw new Error('Enter a changed stage time or penalty first.');
        var reason = A.timingReasonDrafts[reviewKey];
        if (!reason || !reason.trim()) throw new Error('Record a reason for this RS timing correction first.');
        if (draft.baseDigest !== E.rallyeSportClassOrderDigest(result))
          throw new Error('The classification changed while these corrections were being entered. Discard the timing draft and enter it again.');
        var edits = Object.keys(draft.rows).map(function (index) {
          return Object.assign({ car: result.entries[+index].car }, draft.rows[index]);
        });
        var preview = E.correctRallyeSportTiming(result, edits);
        if (preview.issues.length) throw new Error(preview.issues.map(function (issue) { return issue.msg; }).join('\n'));
        var affected = preview.result.entries.filter(function (entry, i) {
          var before = result.entries[i];
          return entry.total !== before.total || entry.pos !== before.pos || entry.classPos !== before.classPos;
        });
        var summary = affected.slice(0, 10).map(function (entry) {
          var before = result.entries.filter(function (row) { return row.car === entry.car; })[0];
          return 'Car ' + entry.car + ': ' + (before.total || '—') + ' → ' + (entry.total || '—') +
            ', overall ' + (before.pos || '—') + ' → ' + (entry.pos || '—') +
            ', class ' + (before.classPos || '—') + ' → ' + (entry.classPos || '—');
        }).join('\n');
        if (affected.length > 10) summary += '\n...and ' + (affected.length - 10) + ' more affected rows.';
        if (!window.confirm('Review these calculated timing corrections:\n\n' + summary +
          '\n\nOriginal observations are retained. The classification becomes provisional and previous finality reviews are cleared. Review the event points and confirm finality separately before publishing when required.\n\nApply to the working copy?')) return;
        recordTimingReason(reason);
        data.results[data.results.indexOf(result)] = preview.result;
        delete A.timingReasonDrafts[reviewKey];
        delete A.rsTimingDrafts[reviewKey]; delete A.rsClassOrderDrafts[reviewKey];
        delete A.finalityDrafts[A.year + ':rs:' + result.id];
        toast('Timing corrections applied to the working copy; review the calculated results before publishing.', 'good');
        render();
      }
      if (reviewDraft === undefined) reviewDraft = result && result.classOrderReview && result.classOrderReview.evidence || '';
      var classOrder = result && typeof E.rallyeSportClassOrder === 'function' ? E.rallyeSportClassOrder(result) : { status: 'unavailable', reason: 'Engine needs refresh.' };
      var sourceCategories = Object.create(null);
      (result && result.entries || []).forEach(function (entry) {
        var category = String(entry['class'] || '').replace(/\s+/g, '').toUpperCase();
        if ((entryPolicy || entry.status === 'classified') && category && ['RS0', 'RS2', 'RS4', 'TEST'].indexOf(category) < 0) sourceCategories[category] = entry['class'];
      });
      var eventPath = '#/rallyesport/events/' + encodeURIComponent(event.id);
      return preparationWorksheetEditor('rs', event.id, !!result) +
        '<article class="card rs-editor"><div class="section-head"><h3>' + esc(event.name || event.id) + '</h3>' + btn(function () {
        if (pendingTiming()) throw new Error('Review or discard the pending timing correction before removing an event.');
        if (!window.confirm('Remove this RS event, received entries and its independent classification?')) return;
        s.rallyesport = data;
        data.events.splice(eventIndex, 1);
        data.results = data.results.filter(function (r) { return r.eventId !== event.id; });
        if (data.entryLists) data.entryLists = data.entryLists.filter(function (row) { return row.eventId !== event.id; });
        go('#/rallyesport/events');
      }, 'Remove event', 'tiny ghost') + '</div>' +
        rsNav([['event', 'Event & evidence'], ['entries', 'Entries received'], ['source', 'Classification source'], ['stages', 'Stages & reuse'], ['rows', 'Crew rows'], ['preview', 'Points preview']].map(function (item) {
          return [eventPath + '/' + item[0], item[1], item[0]];
        }), pane, 'Selected RS event tasks') + rsPane('event', pane, 'RS event and scoring evidence') + '<div class="form-grid">' +
        fld('RS event name', input(function (v) { event.name = v; }, event.name, 'maxlength="200"')) +
        fld('Dates as printed', input(function (v) { event.dates = v; }, event.dates || '', 'maxlength="200"')) +
        fld('RS round number (optional)', input(function (v) { event.roundNumber = numOrNull(v); }, event.roundNumber, 'inputmode="numeric" min="1"'), 'Independent RS numbering; never derived from an NR round.') +
        fld('Event start date (SSR 7.2 check)', input(function (v) { event.startDate = v || undefined; }, event.startDate || '', 'type="date"'), 'Required only for a double-points event.') +
        fld('Optional associated NR event', select(function (v) { if (v) event.nrEventId = v; else delete event.nrEventId; }, event.nrEventId || '',
          [['', 'No NR event association']].concat((s.events || []).map(function (ev) { return [ev.id, ev.name || ev.id]; })))) +
        fld('SSR applicability for this event', select(function (v) { event.rulesetConfirmed = v === '' ? undefined : v === 'true'; }, event.rulesetConfirmed == null ? '' : String(event.rulesetConfirmed),
          [['', 'Unconfirmed'], ['true', 'Confirmed for selected SSRs'], ['false', 'Not governed by selected SSRs']], 'data-rerender')) +
        fld('Applicability evidence', input(function (v) { event.rulesetEvidence = v; }, event.rulesetEvidence || '', 'maxlength="1000"'), 'For example, the event-specific confirmation and document locator.', 'span2') +
        fld('Championship status', select(function (v) { event.countsForChampionship = v === '' ? undefined : v === 'true'; }, event.countsForChampionship == null ? '' : String(event.countsForChampionship),
          [['', 'Unconfirmed'], ['true', 'Counts toward championship'], ['false', 'Event only; not a championship round']], 'data-rerender')) +
        fld('Championship evidence', input(function (v) { event.championshipEvidence = v; }, event.championshipEvidence || '', 'maxlength="1000"'), '', 'span2') +
        fld('Reviewed event starter count (optional)', input(function (v) { event.starterCount = numOrNull(v); }, event.starterCount, 'inputmode="numeric" min="0"'), 'Count official classified/DNF starters, even without times; DNS does not count. Legacy TEST evidence is not a supported championship status under the entry-based policy.', 'span2') +
        fld('Event starter-count evidence', input(function (v) { event.starterCountEvidence = v; }, event.starterCountEvidence || '', 'maxlength="1000"'), 'Record the source and locator for the reviewed total.', 'span2') +
        fld('Double points', select(function (v) { event.doublePoints = v === '' ? undefined : v === 'true'; }, event.doublePoints == null ? '' : String(event.doublePoints),
          [['', 'Unconfirmed'], ['false', 'No bulletin-confirmed double points'], ['true', 'Bulletin confirms double points']], 'data-rerender')) +
        fld('Double-points bulletin evidence', input(function (v) { event.doublePointsEvidence = v; }, event.doublePointsEvidence || '', 'maxlength="1000"'), '', 'span2') +
        fld('Bulletin issue date (SSR 7.2 check)', input(function (v) { event.doublePointsBulletinDate = v || undefined; }, event.doublePointsBulletinDate || '', 'type="date"'), 'The bulletin must precede the event by at least 14 days.') + '</div>' +
        '</section>' + rsPane('entries', pane, 'RS entries received') + rsEntryListEditor(data, event) +
        '</section>' + (result ? rsPane('source', pane, 'Classification source and finality') + '<h4>Official RS classification</h4><div class="form-grid">' +
          fld('Classification title', input(function (v) { result.title = v; }, result.title || '', 'maxlength="200"')) +
          fld(result.timingCalculation && result.timingCalculation.version >= 2 ? 'Current classification status' : 'Printed finality/status',
            input(function (v) { result.status = v; }, result.status || '', 'maxlength="200" aria-label="Printed finality/status"' +
              (result.timingCalculation && result.timingCalculation.version >= 2 ? ' readonly' : '')),
            result.timingCalculation && result.timingCalculation.version >= 2 ?
              'The original source status is retained with the original observations. Confirm any change to current finality explicitly.' :
              'Enter the source wording; do not infer finality.') +
          fld('Separate scoring-finality review', select(function (v) {
            if (v === 'user-confirmed') {
              result.finalityReview = result.finalityReview || { acceptedForScoring: true, evidence: '' };
              if (result.timingCalculation) result.finalityReview.digest = E.rallyeSportClassOrderDigest(result);
            }
            else delete result.finalityReview;
          }, result.finalityReview && result.finalityReview.acceptedForScoring ? 'user-confirmed' : '',
            [['', 'No separate user finality review'], ['user-confirmed', 'User confirms supplied classification may be scored']], 'data-rerender aria-label="Separate scoring-finality review"'),
            'Use only for an explicit human decision. This does not revise the printed source status or establish external technical clearance.') +
          fld('Finality-review evidence', area(function (v) {
            if (!result.finalityReview || !result.finalityReview.acceptedForScoring) return;
            result.finalityReview.evidence = v;
          }, result.finalityReview && result.finalityReview.evidence || '',
            'rows="2"' + (result.finalityReview && result.finalityReview.acceptedForScoring ? '' : ' disabled')),
            'Required whenever a user-confirmed scoring-finality review is selected.', 'span2') +
          (manualEntry ? '<p class="small span2">This classification was entered manually; a source reference is optional. Its status and results still need explicit review.</p>' : '') +
          fld('Source file/title', input(function (v) { result.source.file = v; }, result.source.file || '', 'maxlength="200"'), manualEntry ? 'Optional for manual entry.' : '') +
          fld('Source description', input(function (v) { result.source.description = v; }, result.source.description || '', 'maxlength="1000"'), manualEntry ?
            'Optional for manual entry.' : 'For an attached/private source without a public URL, identify the document without entering a local path.') +
          fld('Official source URL', input(function (v) { result.source.url = v; }, result.source.url || '', 'type="url" maxlength="2000"'), manualEntry ?
            'Optional for manual entry; use HTTPS if supplied.' : 'HTTPS source for this exact classification.', 'span2') +
          '</div>' + currentFinalityControl(result, 'rs') + '<h4>Classification class-order review</h4><p class="small">' +
          (manualEntry ? 'Review the complete manually entered classification, including each class, status and position.' :
            'Examine the complete classification and every source row, including printed classes, statuses and positions.') +
          ' This permits display-only class positions, not scoring or a change to finality. Classification edits invalidate the review.</p>' +
          '<p class="small" id="rsClassOrderStatus">' + esc(classOrder.status === 'ready' ? result.timingCalculation ?
            'Calculated class order verified against stage timing.' : 'Reviewed snapshot matches.' : classOrder.reason) + '</p>' +
          fld(manualEntry ? 'Private review note (optional)' : 'Private source examination evidence',
            area(function (v) { A.rsClassOrderDrafts[reviewKey] = v; }, reviewDraft, 'rows="2" maxlength="1000" id="rsClassOrderEvidence"'),
            manualEntry ? 'Your confirmation is recorded with the reviewed classification.' :
              'Identify the examined source and completeness evidence; do not include private competitor data.') +
          '<div class="actions">' + btn(function () {
            requireEntryContract();
            var evidence = A.rsClassOrderDrafts[reviewKey];
            if (evidence === undefined) evidence = reviewDraft;
            if (manualEntry && (typeof evidence !== 'string' || !evidence.trim()))
              evidence = 'Administrator confirmed the complete manually entered classification.';
            if (typeof evidence !== 'string' || !evidence.trim() || evidence.length > 1000 || /[\u0000-\u001f\u007f]/.test(evidence)) throw new Error('Provide private source examination evidence before confirming.');
            var digest = E.rallyeSportClassOrderDigest(result);
            var candidate = { version: 1, reviewed: true, digest: digest, evidence: evidence };
            var checked = E.rallyeSportClassOrder(Object.assign({}, result, { classOrderReview: candidate }));
            if (checked.status !== 'ready') throw new Error('Cannot review this class order: ' + checked.reason);
            if (!window.confirm(manualEntry ?
              'I checked the complete manually entered classification, including every class, status and position. Confirm this exact snapshot?' :
              'I examined the complete source and every classification row, including printed class, status and positions. Confirm this exact source and row snapshot?')) return;
            result.classOrderReview = candidate;
            delete A.rsClassOrderDrafts[reviewKey];
            render();
          }, manualEntry ? 'Confirm complete classification' : 'Confirm complete source examination', 'tiny', 'id="rsClassOrderConfirm"') +
          (result.classOrderReview !== undefined ? btn(function () {
            delete result.classOrderReview;
            delete A.rsClassOrderDrafts[reviewKey];
            render();
          }, 'Remove class-order review', 'tiny ghost', 'id="rsClassOrderRemove"') : '') + '</div><div class="form-grid">' +
          (Object.keys(sourceCategories).length ? Object.keys(sourceCategories).map(function (category) {
            return fld('Scoring class for printed ' + esc(sourceCategories[category]), select(function (v) {
              result.classMappings = result.classMappings || {};
              if (v) result.classMappings[category] = v;
              else delete result.classMappings[category];
              if (!Object.keys(result.classMappings).length) {
                delete result.classMappings;
                delete result.classMappingEvidence;
              }
            }, (result.classMappings || {})[category] || '', [['', 'Unmapped'], ['RS2', 'RS2'], ['RS4', 'RS4']], 'data-rerender'));
          }).join('') : '<p class="small muted">No non-standard classified category needs an explicit scoring-class mapping.</p>') +
          fld('Scoring-class mapping evidence', input(function (v) { result.classMappingEvidence = v; }, result.classMappingEvidence || '', 'maxlength="1000"'),
            'Required when a printed category is mapped. This evidence is included with the public classification.', 'span2') +
          fld('Classification notes', area(function (v) { result.notes = lines(v); }, (result.notes || []).join('\n'), 'rows="2"'), '', 'span3') + '</div></section>' +
          rsPane('stages', pane, 'RS stages and independent time reuse') + '<div class="form-grid">' +
          fld('Optional linked NR round', select(function (v) {
            var oldRound = result.nrRoundId;
            if (v) result.nrRoundId = v; else delete result.nrRoundId;
            if (oldRound !== result.nrRoundId) (result.entries || []).forEach(function (entry) {
              (entry.timeEvidence || []).forEach(function (evidence, i) {
                if (evidence) { entry.timeEvidence[i] = null; entry.times[i] = null; }
              });
            });
            render();
          }, result.nrRoundId || '', nrRoundChoices, 'data-rerender' + (isRawTiming ? ' disabled' : ''))) +
          '</div>' +
          (isRawTiming && !isLinkedTiming ? '<div class="card subcard"><h4>Reviewed NR master timing</h4>' +
            '<p class="small">Choose a round, then review every suggested stage and crew mapping. An exact identity match is only a suggestion; each mapping remains visible for review.</p>' +
            fld('NR master round', select(function (v) { chooseNrMaster(v); }, linkDraft && linkDraft.roundId || '',
              [['', 'Choose an NR round']].concat(nrRoundChoices.slice(1)), 'data-rerender id="rsMasterRound"')) +
            (linkDraft ? (function () {
              var master = rawRound(linkDraft.roundId, A.year);
              if (!master) return '<p class="bad-line">This NR round has no classification to link.</p>';
              return '<div class="form-grid">' + result.stages.map(function (stage, i) {
                return fld('NR stage for ' + esc(stage.label), select(function (v) { linkDraft.stages[i] = v; },
                  linkDraft.stages[i] || '', [['', 'Choose a stage']].concat((master.stages || []).map(function (name) { return [name, name]; }))));
              }).join('') + result.entries.map(function (entry, i) {
                return fld('NR crew for RS car ' + esc(entry.car), select(function (v) { linkDraft.entries[i] = v; },
                  linkDraft.entries[i] || '', [['', 'Choose a crew']].concat((master.entries || []).map(function (row) {
                    return [String(row.car), '#' + row.car + ' ' + row.driver + (row.codriver ? ' / ' + row.codriver : '')];
                  }))));
              }).join('') + fld('Reason for NR to RS link', input(function (value) {
                A.timingReasonDrafts['link:' + reviewKey] = value;
              }, A.timingReasonDrafts['link:' + reviewKey] || '', 'maxlength="150" id="rsLinkReason"')) +
                '</div><div class="actions">' + btn(reviewNrLink, 'Review and link NR timing', 'primary', 'id="rsLinkReview"') +
                btn(function () { delete A.rsLinkDrafts[reviewKey]; render(); }, 'Discard link choices', 'ghost') + '</div>';
            })() : '') + '</div>' : '') +
          (isLinkedTiming ? '<div class="callout"><div><b>Linked to NR master timing</b><p>Review timing corrections or stage cancellations in <a href="#/results/' +
            encodeURIComponent(result.nrRoundId) + '">the NR round</a>. RS penalties, classes and statuses remain separate.</p></div></div>' : '') +
          '<div class="section-head"><h4>Explicit RS stage selection and optional NR stage mapping</h4>' + btn(function () {
            var n = stages.length + 1, label = 'SS' + n;
            stages.push({ id: uniqueId(label.toLowerCase(), Object.fromEntries(stages.map(function (x) { return [x.id, true]; }))), label: label });
            (result.entries || []).forEach(function (entry) { entry.times = (entry.times || []).concat([null]); entry.stagePos = (entry.stagePos || []).concat([null]); if (entry.timeEvidence) entry.timeEvidence.push(null); });
            render();
          }, '+ Add selected RS stage', 'tiny', isRawTiming ? 'disabled' : '') + '</div>' +
          (stages.length ? stages.map(function (stage, stageIndex) {
            var stageOptions = [['', 'RS-only / no NR mapping']].concat((nrRaw && nrRaw.stages || []).map(function (nrStage) { return [nrStage, nrStage]; }));
            return '<div class="form-grid tight bordered">' + fld('Stable stage ID', input(function (v) { stage.id = v; }, stage.id, 'maxlength="40"' + (isRawTiming ? ' readonly' : ''))) +
              fld('Official stage name', input(function (v) { stage.label = v; }, stage.label, 'maxlength="40"' + (isRawTiming ? ' readonly' : ''))) +
              fld('Explicit NR stage mapping', select(function (v) {
                if (v) stage.nrStage = v; else delete stage.nrStage;
                (result.entries || []).forEach(function (entry) {
                  if (entry.timeEvidence && entry.timeEvidence[stageIndex]) {
                    entry.timeEvidence[stageIndex] = null; entry.times[stageIndex] = null;
                  }
                });
              }, stage.nrStage || '', stageOptions, 'data-rerender' + (isRawTiming ? ' disabled' : ''))) +
              '<div class="fld">' + btn(function () {
                if (!window.confirm('Remove this RS stage and its corresponding times?')) return;
                stages.splice(stageIndex, 1);
                (result.entries || []).forEach(function (entry) { entry.times.splice(stageIndex, 1); if (entry.stagePos) entry.stagePos.splice(stageIndex, 1); if (entry.timeEvidence) entry.timeEvidence.splice(stageIndex, 1); });
                render();
              }, 'Remove stage', 'tiny ghost', isRawTiming ? 'disabled' : '') + '</div></div>';
          }).join('') : '<p class="small muted">No stages selected. Add only stages supported by this RS classification.</p>') +
          (isLinkedTiming ? '<p class="small muted">These reviewed stage mappings follow the NR master after an explicit correction review.</p>' :
            '<p class="small muted">Time reuse copies reviewed values into blank RS cells only. Existing conflicts, missing observations and RS-only crews are preserved. No NR status, class, position, penalty or points is copied; later NR edits do not update this snapshot.</p>') +
          btn(function () { copyReviewedRsTimes(result, A.year); render(); }, 'Review and copy mapped NR stage times', 'tiny', isRawTiming ? 'disabled' : '') + '</section>' +
          rsPane('rows', pane, 'Official classification crew rows') +
          (isRawTiming ? '<div class="callout"><div><b>Correcting imported timing</b><p>' + (isLinkedTiming ?
            'Change RS penalties below; linked stage times are corrected in the NR round. Review recalculated totals and positions before publishing.' :
            'Change stage times or penalties below, then review the recalculated totals and positions.') +
            ' The original source observations are retained; existing finality reviews must be confirmed again.</p>' +
            fld('Reason for RS timing correction', input(function (value) { A.timingReasonDrafts[reviewKey] = value; },
              A.timingReasonDrafts[reviewKey] || '', 'maxlength="150" id="rsTimingReason"')) + '<div class="actions">' +
            btn(reviewTimingDraft, 'Review timing corrections', 'tiny', 'id="rsTimingReview"') +
            btn(function () { delete A.rsTimingDrafts[reviewKey]; render(); }, 'Discard timing draft', 'tiny ghost') + '</div></div></div>' : '') +
          '<div class="section-head"><h4>Official classification rows</h4>' + btn(function () {
            result.entries.push({ car: '', driver: '', codriver: '', class: manualEntry ? '' : 'RS2', status: 'unreviewed', pos: null, classPos: null,
              times: stages.map(function () { return null; }), stagePos: stages.map(function () { return null; }), penalty: null, total: null, invited: null });
            render();
          }, '+ Add classification row', 'tiny', isRawTiming ? 'disabled' : '') + '</div>' +
          (result.entries || []).map(function (entry, rowIndex) {
            function field(label, key, value, attrs) { return fld(label, input(function (v) { entry[key] = v; }, value == null ? '' : value, attrs || '')); }
            function setIdentity(role, value) {
              entry.identityReview = entry.identityReview || { evidence: '' };
              if (value) entry.identityReview[role === 'driver' ? 'driverId' : 'codriverId'] = value;
              else delete entry.identityReview[role === 'driver' ? 'driverId' : 'codriverId'];
              if (!entry.identityReview.driverId && !entry.identityReview.codriverId && !entry.identityReview.evidence) delete entry.identityReview;
            }
            var identityChoices = [['', 'Unreviewed / source name only']].concat(peopleDoc().people.slice()
              .sort(function (a, b) { return a.name.localeCompare(b.name); })
              .map(function (person) { return [person.id, person.name]; }));
            var disclosure = event.id + '-row-' + rowIndex;
            return '<details class="rs-crew-row" data-rs-disclosure="' + esc(disclosure) + '"' + (A.open[disclosure] || !entry.car ? ' open' : '') + '><summary><span class="rs-row-number">#' + esc(entry.car || '?') + '</span><span><b>' + esc(entry.driver || 'New driver') + (entry.codriver ? ' / ' + esc(entry.codriver) : '') + '</b><small>' +
              esc((entry['class'] || 'Class unknown') + ' · ' + (entry.status || 'Status unknown') + ' · Row ' + (rowIndex + 1)) + '</small></span></summary><div class="rs-row-body"><div class="actions">' +
              btn(function () { result.entries.splice(rowIndex, 1); A.open = {}; render(); }, 'Remove row', 'tiny bad', isRawTiming ? 'disabled' : '') + '</div>' +
              '<div class="form-grid tight">' + field('Car', 'car', entry.car, 'maxlength="40"' + (isRawTiming ? ' readonly' : '')) + field('Driver profile name', 'driver', entry.driver) +
              field('Co-driver profile name', 'codriver', entry.codriver || '') +
              fld('Reviewed driver identity (optional)', select(function (v) { setIdentity('driver', v); },
                entry.identityReview && entry.identityReview.driverId || '', identityChoices, 'data-rerender')) +
              fld('Reviewed co-driver identity (optional)', select(function (v) { setIdentity('codriver', v); },
                entry.identityReview && entry.identityReview.codriverId || '', identityChoices, 'data-rerender')) +
              fld('Identity-review evidence', area(function (v) {
                entry.identityReview = entry.identityReview || {};
                entry.identityReview.evidence = v;
                if (!entry.identityReview.driverId && !entry.identityReview.codriverId && !v) delete entry.identityReview;
              }, entry.identityReview && entry.identityReview.evidence || '', 'rows="2"'),
                'Required when either reviewed identity is selected. Keep printed source names above unchanged; never identify a person or role from car number alone. Use an NR main spelling only for a reviewed same-event car-and-crew match.', 'span2') +
              field('Printed RS category', 'class', entry['class'], 'maxlength="80"' + (isRawTiming ? ' readonly' : '')) +
              field('Printed vehicle/model (optional)', 'vehicle', entry.vehicle || '', 'maxlength="200"') +
              fld('Printed RS status', entryPolicy && ['classified', 'DNF', 'DNS'].indexOf(entry.status) >= 0 ?
                select(function (v) { entry.status = v; }, entry.status, [['classified', 'classified'], ['DNF', 'DNF'], ['DNS', 'DNS']], 'data-rerender' + (isRawTiming ? ' disabled' : '')) :
                input(function (v) { entry.status = v; }, entry.status, 'maxlength="80" data-rerender' + (isRawTiming ? ' readonly' : '')),
                entryPolicy ? 'Supported result statuses: classified, DNF, DNS. Retain printed TEST only for the reviewed launch exception; unsupported inputs block publication.' : '') +
              (entryPolicy && (entry.status === 'TEST' || E.normClass(entry['class']) === 'TEST') ?
                fld('Private launch-only RS0 review evidence', area(function (v) {
                  if (v) entry.launchNonScoringReview = { evidence: v };
                  else delete entry.launchNonScoringReview;
                }, entry.launchNonScoringReview && entry.launchNonScoringReview.evidence || '', 'rows="2" maxlength="1000"'),
                  'Only the explicitly confirmed launch crew, both roles, at a non-scoring event with no round number. Preserves printed TEST and all times. Never applies to later championship entries.', 'span2') : '') +
              field('Additional start evidence (optional; official DNF already establishes a start)', 'startEvidence', entry.startEvidence || '', 'maxlength="1000"') +
              fld(isRawTiming ? 'Calculated overall position' : 'Official overall position', input(function (v) { entry.pos = numOrNull(v); }, entry.pos, 'inputmode="numeric" data-rerender' + (isRawTiming ? ' readonly' : ''))) +
              fld(isRawTiming ? 'Calculated class position' : 'Official class position', input(function (v) { entry.classPos = numOrNull(v); }, entry.classPos, 'inputmode="numeric"' + (isRawTiming ? ' readonly' : ''))) +
              field(isRawTiming ? 'Calculated total' : 'Official total', 'total', entry.total || '', isRawTiming ? 'readonly' : '') +
              (isRawTiming ? fld('Separate penalty', input(function (v) { setTimingDraft(rowIndex, 'penalty', v.trim()); },
                timingDraft && timingDraft.rows[rowIndex] && Object.prototype.hasOwnProperty.call(timingDraft.rows[rowIndex], 'penalty') ?
                  timingDraft.rows[rowIndex].penalty : entry.penalty || '')) : field('Separate penalty', 'penalty', entry.penalty || '')) +
              (entryPolicy ? '<p class="small muted">Entry-based eligibility: invitation evidence does not exclude either crew role.</p>' :
                fld('Invitation status', select(function (v) { entry.invited = v === '' ? undefined : v === 'true'; }, entry.invited == null ? '' : String(entry.invited),
                [['', 'Unreviewed'], ['false', 'Not invitational'], ['true', 'Invitational — no championship points']], 'data-rerender'))) +
              fld('Stage times in selected-stage order', input(function (v) {
                var times = v.split(',').map(function (x) { x = x.trim(); return x || null; });
                if (isRawTiming) setTimingDraft(rowIndex, 'times', times);
                else {
                  entry.times = times;
                  if (entry.timeEvidence) entry.timeEvidence = entry.timeEvidence.map(function (evidence, i) { return evidence && evidence.value === entry.times[i] ? evidence : null; });
                }
              }, ((timingDraft && timingDraft.rows[rowIndex] && timingDraft.rows[rowIndex].times) || entry.times || []).map(function (v) { return v == null ? '' : v; }).join(', '),
                'placeholder="e.g. 01:23.45, 02:10.00"' + (isLinkedTiming ? ' readonly' : '')), isLinkedTiming ?
                  'Linked times are reviewed and corrected in the NR round.' : isRawTiming ?
                  'Corrections remain a draft until reviewed; blanks stay missing, never zero.' : 'Comma-separated; blanks stay missing, never zero.', 'span2') +
              fld('Official stage positions (optional)', input(function (v) { entry.stagePos = v.split(',').map(function (x) { return x.trim() ? numOrNull(x) : null; }); },
                (entry.stagePos || []).map(function (v) { return v == null ? '' : v; }).join(', '), 'placeholder="e.g. 2, 1"' + (isRawTiming ? ' readonly' : '')), 'Comma-separated in selected-stage order.', 'span2') +
              fld('Row notes', area(function (v) { entry.notes = lines(v); }, (entry.notes || []).join('\n'), 'rows="2"'), '', 'span2') + '</div></div></details>';
          }).join('') +
          (!(result.entries || []).length ? '<p class="small muted">No source rows yet. Add the complete official classification; never infer missing rows from entry lists.</p>' : '') + '</section>' +
          rsPane('preview', pane, 'RS event points preview') +
          (scoreRow ? '<div class="card subcard"><h4>Current RS event-points preview</h4><p><b>' + esc(scoreRow.status) + '</b> — ' + esc(scoreRow.reason || 'Points are calculated independently for each eligible crew role.') + '</p>' +
            (scoreRow.status === 'ready' ? '<div class="table-wrap"><table class="data"><thead><tr><th>Car</th><th>Driver</th><th>Driver points</th><th>Co-driver</th><th>Co-driver points</th></tr></thead><tbody>' +
              (result.entries || []).map(function (entry) {
                var p = (scoreRow.entries || []).filter(function (row) { return row.car === String(entry.car); })[0] || {};
                return '<tr><td>' + esc(entry.car) + '</td><td>' + esc(entry.driver) + '</td><td class="num">' + (p.driverPoints == null ? '—' : p.driverPoints) + '</td><td>' + esc(entry.codriver || '—') + '</td><td class="num">' + (p.codriverPoints == null ? '—' : p.codriverPoints) + '</td></tr>';
              }).join('') + '</tbody></table></div>' : '<p class="small muted">No points are shown while the supported rule inputs are incomplete.</p>') + '</div>' : '<div class="card empty">No championship score is established for this event. Check Event &amp; evidence, Season setup and People &amp; eligibility.</div>') +
          '</section>' : '<div class="card empty"><p>No classification is recorded for this event. Enter the classification manually or provide a source reference.</p>' + btn(function () {
            var id = uniqueId(event.id + '-classification', Object.fromEntries(data.results.map(function (r) { return [r.id, true]; })));
            data.results.push({ id: id, eventId: event.id, title: '', status: '', stages: [],
              source: { file: '', url: '', manualEntry: true }, notes: [], entries: [] });
            go(eventPath + '/source');
          }, '+ Add classification', '', 'id="rsAddClassification"') + '</div>') + '</article>';
    }).join('') + '</div>';
    return html;
  }
  function viewSeason() {
    var s = season(), st = site(); s.classes = s.classes || []; s.documents = s.documents || []; s.pointsScale = s.pointsScale || { overall: [], cls: [] };
    var msa = s.msa || (s.msa = { label: '', url: '', generated: '', confirmedRounds: [] }); msa.confirmedRounds = msa.confirmedRounds || [];
    var html = pageHead(A.year + ' · settings', A.year + ' season settings', 'Championship rules for this season. Changing the points scale or classes recalculates every round of the season.',
      +st.currentSeason === A.year ? '<span class="badge final">The public site opens on this season</span>' : '<div class="actions">' + btn(function () { st.currentSeason = A.year; render(); }, 'Open the public site on ' + A.year) + '</div>');
    html += aiReviewedSettingsCard(s);
    if (A.year > 2026) {
      var nrReviewNeeded = AI.nrRulesReviewRequired(s);
      html += '<div class="card"><h3>NR rules for this season</h3><p>' +
        (nrReviewNeeded ? '<strong>NR results can be published; points and standings remain unavailable until scoring is configured.</strong>' :
          s.simpleScoring ? '<strong>A simple NR points profile is configured.</strong>' :
          '<strong>The supported NR rules and current scoring settings have been reviewed.</strong>') +
        ' Copied settings do not confirm a new season’s rules. Compare the actual regulations and the classes, points scales and minimum starts below.</p>' +
        '<details open><summary>Rules implemented by the existing NR engine</summary><ul>' +
        '<li>Use official classification order. Class-only crews are excluded from overall points and the remaining crews are re-ranked; class points use the scored-class order.</li>' +
        '<li>Round points are overall plus class points. All rounds count without weighting or bonuses; restart scoring is not supported.</li>' +
        '<li>Driver and co-driver receive equal points unless an explicit credit override applies. DNF counts as a zero-point start; DNS is not a start. Extra starts require official standings evidence.</li>' +
        '<li>Eligibility uses minimum starts, with eligible crews first. Ties use overall-position countback, then name.</li>' +
        '<li>Scored class uses a row override, then the credited driver’s season class, then the printed class. Co-driver class is display-only; there are no membership filters.</li>' +
        '</ul></details><p class="small">Confirm only if the applicable rules are known and match every item. Unknown or different policies are unsupported; confirmation does not implement them. No source link is required for this manual review.</p>' +
        (nrReviewNeeded && s._aiImport ? '<p class="small">This season has an existing imported regulations review. Reconcile that review above before publishing.</p>' :
          nrReviewNeeded ? btn(function () {
          if (A.mode === 'live' && !A.user) throw new Error('Sign in before confirming these rules.');
          if (!window.confirm('Have you checked that every applicable NR rule matches the displayed supported policy and that the current class and points settings are correct? Unknown or different rules are not supported.')) return;
          s._nrRulesReview = AI.confirmSupportedNrRules(s);
          toast('Supported NR rules confirmed in the working copy. Review & publish records the signed-in administrator.', 'good');
          render();
        }, 'Confirm supported NR rules', 'tiny', 'id="confirmNrRules"') : '') + '</div>';
    }
    html += '<div class="card"><h3>Championship</h3><div class="form-grid">' +
      fld('Championship name', input(function (v) { s.championship = v; }, s.championship), '', 'span2') + fld('Short name', input(function (v) { s.shortName = v; }, s.shortName)) +
      fld('Season status', select(function (v) { s.status = v; }, s.status || '', [['planned', 'Planned'], ['in progress', 'In progress'], ['complete', 'Complete']])) +
      fld('Minimum starts to be eligible', input(function (v) { s.minStarts = numOrNull(v) || 0; }, s.minStarts, 'inputmode="numeric"')) +
      fld('Overall points (1st, 2nd, 3rd…)', input(function (v) { s.pointsScale.overall = nums(v); }, s.pointsScale.overall.join(', ')), 'Comma-separated.', 'span2') +
      fld('Class points (1st, 2nd, 3rd…)', input(function (v) { s.pointsScale.cls = nums(v); }, s.pointsScale.cls.join(', ')), 'Comma-separated.', 'span2') +
      fld('Season notes (shown under “Sources & data notes”)', area(function (v) { s.notes = lines(v); }, (s.notes || []).join('\n'), 'rows="3"'), 'One per line.', 'span2') + '</div></div>';
    html += '<div class="card"><h3>Classes</h3>' + listEditor(s.classes, [
      function (c) { return fld('Class', input(function (v) { c.id = E.normClass(v); }, c.id, 'class="w4"')); },
      function (c) { return fld('Description', input(function (v) { c.desc = v; }, c.desc), '', 'span2'); },
      function (c) { return '<div class="fld">' + check(function (v) { if (v) c.classOnly = true; else delete c.classOnly; }, c.classOnly, 'Class points only (no overall points)') + '</div>'; }
    ], '+ Add class', function () { return { id: '', desc: '' }; }) + '</div>';
    html += '<div class="card"><h3>MSA standings</h3><p class="small muted">The official championship points published by MSA. Rounds ticked here show “Points match MSA”; the rest show “Points calculated”.</p><div class="form-grid">' +
      fld('Label', input(function (v) { msa.label = v; }, msa.label)) + fld('Link to the latest MSA points PDF', input(function (v) { msa.url = v; }, msa.url, 'type="url" placeholder="https://"'), '', 'span2') +
      fld('Published', input(function (v) { msa.generated = v; }, msa.generated, 'placeholder="15 September ' + A.year + '"')) + '</div>' +
      '<div class="chk-row">' + (s.rounds || []).map(function (r, i) {
        return check(function (v) { var k = msa.confirmedRounds.indexOf(r.id); if (v && k < 0) msa.confirmedRounds.push(r.id); if (!v && k >= 0) msa.confirmedRounds.splice(k, 1); msa.confirmedRounds.sort(function (a, b) { return roundNo(a) - roundNo(b); }); }, msa.confirmedRounds.indexOf(r.id) >= 0, 'R' + (i + 1));
      }).join('') + '</div></div>';
    html += '<div class="card"><h3>Regulations &amp; documents</h3><p class="small muted">Shown on the Info page: sporting regulations (SSRs), bulletins, the MSA standings and so on. Link to the official copy (for example on motorsport.co.za).</p>' + listEditor(s.documents, [
      function (d) { return fld('Title', input(function (v) { d.title = v; }, d.title), '', 'span2'); },
      function (d) { return fld('Kind', select(function (v) { d.kind = v; }, d.kind || 'SSR', [['SSR', 'SSR'], ['Bulletin', 'Bulletin'], ['Standings', 'Standings'], ['Regulations', 'Regulations'], ['Other', 'Other']])); },
      function (d) { return fld('Date', input(function (v) { d.date = v; }, d.date, 'type="date"')); },
      function (d) { return fld('Link', input(function (v) { d.url = v; }, d.url, 'placeholder="https://"'), '', 'span2'); }
    ], '+ Add document', function () { return { title: '', kind: 'SSR', date: '', url: '' }; }) + '</div>';
    var hasResults = (s.rounds || []).some(function (r) { return r.results; });
    html += '<div class="section"><div class="section-head"><h2>Start the next season</h2></div>' + newSeasonCard() + '</div>';
    if (!hasResults && years().length > 1) html += '<div class="card danger"><h3>Delete the ' + A.year + ' season</h3><p class="small">Only possible while it has no NR results.</p>' + btn(function () {
      var hasRs = !!s.rallyesport;
      var warning = 'Delete the ' + A.year + ' season?' + (hasRs ?
        ' This also removes all RallyeSport events, official classifications/results, source and stage-time evidence, and season-scoped Non-Scoring RS Member decisions.' : '');
      if (!window.confirm(warning)) return;
      dropDoc(seasonPath(A.year)); A.dropPublic.push('season_' + A.year); st.seasons = st.seasons.filter(function (x) { return +x.year !== A.year; });
      if (+st.currentSeason === A.year) st.currentSeason = years()[0];
      A.year = years()[0]; go('#/');
    }, 'Delete season', 'bad') + '</div>';
    return html;
  }

  /* ------------------------------------------------------------------ site & info */
  var NETWORKS = [['facebook', 'Facebook'], ['instagram', 'Instagram'], ['whatsapp', 'WhatsApp'], ['youtube', 'YouTube'], ['tiktok', 'TikTok'], ['x', 'X'], ['website', 'Website']];
  function rallyActivationId() {
    return window.crypto && window.crypto.randomUUID ? window.crypto.randomUUID() : Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
  }
  function prepareRallyNotice() {
    var st = site(), d = A.docs[SITE], before = d && d.orig ? JSON.parse(d.orig).activeRally : undefined;
    // Restore and undo can reactivate an old notice too; never reuse its old bypass.
    if (st && st.activeRally && st.activeRally.enabled && AI.canonical(before) !== AI.canonical(st.activeRally)) {
      st.activeRally.activationId = rallyActivationId();
    }
  }
  function activeRallyCard(st) {
    var n = st.activeRally || { enabled: false, name: '', url: 'https://nrcsa.co.za/' };
    function edit() {
      if (!st.activeRally) st.activeRally = { enabled: false, name: '', url: 'https://nrcsa.co.za/', activationId: rallyActivationId() };
      return st.activeRally;
    }
    return '<div class="card" id="activeRallySettings"><h3>Rally in progress</h3>' +
      '<p class="small muted">Manual public notice for entries, SSRs and active-event information. Nothing changes live until you review and publish. Admin access and the disclaimer stay available.</p>' +
      check(function (on) { var cfg = edit(); cfg.enabled = on; if (on) cfg.activationId = rallyActivationId(); }, n.enabled,
        'Enable the active-rally notice', 'id="activeRallyEnabled"') +
      '<div class="form-grid">' + fld('Rally name', input(function (v) { edit().name = v.trim(); }, n.name, 'id="activeRallyName" maxlength="120"'),
        'For example: Example Rally', 'span2') +
      fld('Official NRC destination', input(function (v) { edit().url = v.trim(); }, n.url, 'id="activeRallyUrl" type="url"'),
        'HTTPS on nrcsa.co.za or www.nrcsa.co.za only; an official event page is allowed.', 'span3') + '</div>' +
      '<p class="small">Visitors initially see a full-page yellow notice. &ldquo;View past results&rdquo; bypasses it for that browser visit, leaving a yellow reminder on every public page. A changed rally or reactivation shows the full notice again. It is never enabled from calendar dates or results.</p></div>';
  }
  function viewSite() {
    var st = site(); st.info = st.info || {}; st.info.documents = st.info.documents || []; st.social = st.social || []; st.contact = st.contact || {};
    var html = pageHead('Whole site', 'Site &amp; info', 'Text and links on the Info page and around the site. Social links without an address show as “Coming soon”.');
    html += '<div class="card"><h3>Basics</h3><div class="form-grid">' + fld('Site name', input(function (v) { st.siteName = v; }, st.siteName)) +
      fld('Tagline', input(function (v) { st.tagline = v; }, st.tagline), '', 'span2') + fld('Intro on the Info page', area(function (v) { st.info.intro = v.trim(); }, st.info.intro, 'rows="4"'), '', 'span3') + '</div></div>';
    html += activeRallyCard(st);
    var analytics = st.analytics || { enabled: false, measurementId: '' };
    function editAnalytics() {
      if (!st.analytics) st.analytics = { enabled: false, measurementId: '' };
      return st.analytics;
    }
    html += '<div class="card" id="analyticsSettings"><h3>Google Analytics 4</h3>' +
      '<p class="small muted">Optional background analytics on public pages only. Nothing changes live until Review &amp; publish. Visitors can turn it off on the dedicated Privacy &amp; analytics page, linked from Info and the footer. No privacy popup.</p>' +
      check(function (on) { editAnalytics().enabled = on; }, analytics.enabled, 'Enable Google Analytics', 'id="analyticsEnabled"') +
      '<div class="form-grid">' + fld('GA4 Measurement ID', input(function (v) { editAnalytics().measurementId = v.trim(); },
        analytics.measurementId, 'id="analyticsMeasurementId" maxlength="12" autocomplete="off" spellcheck="false" placeholder="G-XXXXXXXXXX"'),
        'G- followed by 10 uppercase letters or digits. Leave empty and disabled until your new web stream is ready.', 'span2') + '</div>' +
      '<p class="small">This ID is stored in the database, not the code, but is public in visitors\' browsers; it is not a password. Turn off all Enhanced Measurement in the GA web stream before enabling here (including browser-history pageviews, search and form interactions). Only manual, generic page categories are sent. No advertising features or admin tracking are added. See <code>docs/runbook.md</code> for setup and verification. Background loading is not evidence of visitor consent or legal compliance.</p></div>';
    html += '<div class="card"><h3>Social media</h3>' + listEditor(st.social, [
      function (x) { return fld('Network', select(function (v) { x.network = v; }, x.network, NETWORKS)); },
      function (x) { return fld('Label', input(function (v) { x.label = v; }, x.label)); },
      function (x) { return fld('Address', input(function (v) { x.url = v.trim(); }, x.url, 'type="url" placeholder="https:// — leave empty for “Coming soon”"'), '', 'span2'); }
    ], '+ Add social link', function () { return { network: 'facebook', label: 'Facebook', url: '' }; }) + '</div>';
    html += '<div class="card"><h3>Useful links</h3>' + listEditor(st.info.documents, [
      function (d) { return fld('Title', input(function (v) { d.title = v; }, d.title), '', 'span2'); },
      function (d) { return fld('Link', input(function (v) { d.url = v.trim(); }, d.url, 'type="url" placeholder="https://"'), '', 'span2'); },
      function (d) { return fld('Note', input(function (v) { d.note = v; }, d.note)); }
    ], '+ Add link', function () { return { title: '', url: '', note: '' }; }) + '</div>';
    html += '<div class="card"><h3>Contact</h3><div class="form-grid">' + fld('Email address', input(function (v) { st.contact.email = v.trim(); }, st.contact.email, 'type="email"'), 'Shown publicly. Leave empty to hide.') +
      fld('Note', area(function (v) { st.contact.note = v.trim(); }, st.contact.note, 'rows="2"'), '', 'span2') + '</div></div>';
    html += adminsCard();
    return html;
  }

  function adminsCard() {
    var html = '<div class="card" id="admins"><h3>Admins</h3><p class="small muted">Google accounts that can sign in to this admin. Changes here take effect immediately (they aren\'t part of a publish).</p>';
    if (A.mode !== 'live' || !A.admins) return html + '<p class="small">The admin list is managed here once you\'re signed in.</p></div>';
    var list = A.admins.list, na = A.newAdmin || (A.newAdmin = { email: '' });
    html += '<table class="data mini"><tbody>' + list.map(function (em) {
      return '<tr><td>' + esc(em) + (A.user && em === A.user.email ? ' <span class="small muted">(you)</span>' : '') + '</td><td class="num">' + (list.length > 1 ? btn(async function () {
        if (!window.confirm('Remove ' + em + ' from the admins?' + (A.user && em === A.user.email ? ' You will lose access yourself.' : ''))) return;
        await saveAdmins(list.filter(function (x) { return x !== em; })); toast(em + ' removed.', 'good'); render();
      }, 'Remove', 'tiny ghost') : '<span class="small muted">last admin</span>') + '</td></tr>';
    }).join('') + '</tbody></table><div class="form-grid">' + fld('Add a Google account', input(function (v) { na.email = v; }, na.email, 'type="email" placeholder="name@gmail.com" id="newAdmin"')) +
      '<div class="fld">' + btn(async function () {
        var em = String(na.email || '').trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) throw new Error('Type the person\'s full Google email address.');
        if (list.indexOf(em) >= 0) throw new Error(em + ' is already an admin.');
        await saveAdmins(list.concat([em])); A.newAdmin = null; toast(em + ' can now sign in.', 'good'); render();
      }, 'Add admin', 'primary', 'id="addAdminBtn"') + '</div></div><p class="small muted">They sign in at this page with that Google account. Ask them to turn on 2-Step Verification for it.</p></div>';
    return html;
  }

  /* ------------------------------------------------------------------ history */
  function viewHistory() {
    var html = pageHead('Every published change', 'History', 'Each publish is recorded with who made it and when. Undo puts the data back the way it was before that change; you review it before publishing.');
    if (A.mode !== 'live') return html + '<div class="card empty">The history is kept in the database. Sign in to see it.</div>';
    if (!A.history) {
      A.history = { loading: true }; var version = sessionVersion;
      loadHistory().then(function (g) { if (version !== sessionVersion || A.mode !== 'live') return; A.history = { groups: g }; if (route().view === 'history') render(); },
        function (e) { if (version !== sessionVersion || A.mode !== 'live') return; A.history = { error: e.message }; if (route().view === 'history') render(); });
    }
    if (A.history.loading) return html + '<div class="card empty">Loading the history…</div>';
    if (A.history.error) return html + '<div class="callout bad"><div>' + esc(A.history.error) + '</div></div>';
    var gs = A.history.groups.slice(0, 40);
    if (!gs.length) return html + '<div class="card empty">Nothing has been published yet.</div>';
    return html + '<div class="table-wrap"><table class="data"><thead><tr><th>When</th><th>Change</th><th>By</th><th>What changed</th><th></th></tr></thead><tbody>' + gs.map(function (g) {
      var first = g.items.some(function (it) { return it.path === SITE && it.kind === 'add'; });
      return '<tr><td class="nowrap">' + esc(when(g.at)) + '</td><td>' + esc(g.message) + '</td><td class="small">' + esc(g.by) + '</td><td class="small">' + esc(g.items.map(function (it) { return label(it.path); }).join(', ')) + '</td><td>' +
        (first ? '<span class="small muted">First load</span>' : btn(function () {
          if (pendingTiming()) throw new Error('Review or discard the pending timing correction before staging an undo.');
          if (changes().length && !window.confirm('You have unpublished changes. Undoing this change adds to them. Continue?')) return;
          if (!stageUndo(g)) return;
          A.undoMsg = 'Undo: ' + g.message; toast('Undo staged for “' + g.message + '”. Review it, then publish.', 'good'); go('#/publish');
        }, 'Undo', 'tiny')) + '</td></tr>';
    }).join('') + '</tbody></table></div><p class="small muted">Undoing an older change also reverts any later edits to the same items. Check the review screen before publishing. Photos aren\'t kept in the history, so an undo can remove a photo but not bring one back.</p>';
  }

  /* ------------------------------------------------------------------ review & publish */
  function diffLines(a, b) {
    var A1 = a.split('\n'), B1 = b.split('\n'), s = 0;
    while (s < A1.length && s < B1.length && A1[s] === B1[s]) s++;
    var ea = A1.length - 1, eb = B1.length - 1;
    while (ea >= s && eb >= s && A1[ea] === B1[eb]) { ea--; eb--; }
    var a2 = A1.slice(s, ea + 1), b2 = B1.slice(s, eb + 1), n = a2.length, m = b2.length, out = [];
    if (n * m > 4e6) return [{ t: '~', s: n + ' lines replaced by ' + m + ' lines' }];
    var dp = []; for (var i = 0; i <= n; i++) dp.push(new Uint32Array(m + 1));
    for (i = n - 1; i >= 0; i--) for (var j = m - 1; j >= 0; j--) dp[i][j] = a2[i] === b2[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    i = 0; j = 0;
    while (i < n && j < m) { if (a2[i] === b2[j]) { out.push({ t: ' ', s: a2[i] }); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) out.push({ t: '-', s: a2[i++] }); else out.push({ t: '+', s: b2[j++] }); }
    while (i < n) out.push({ t: '-', s: a2[i++] }); while (j < m) out.push({ t: '+', s: b2[j++] });
    var res = A1.slice(Math.max(0, s - 2), s).map(function (x) { return { t: ' ', s: x }; });
    var run = [];
    out.forEach(function (o) { if (o.t === ' ') run.push(o); else { if (run.length > 5) res.push(run[0], run[1], { t: '~', s: '…' }, run[run.length - 2], run[run.length - 1]); else res = res.concat(run); run = []; res.push(o); } });
    res = res.concat(run.length > 5 ? [run[0], run[1], { t: '~', s: '…' }] : run);
    return res.concat(A1.slice(ea + 1, ea + 3).map(function (x) { return { t: ' ', s: x }; }));
  }
  function autoMessage(list) {
    if (A.undoMsg) return A.undoMsg;
    if (list.some(function (c) { return c.path === SITE && c.kind === 'add'; })) return 'Load the results data into the database';
    var parts = [], seen = {};
    list.forEach(function (c) {
      var m, t;
      if ((m = c.path.match(/rounds\/(.+)\.json$/))) t = (c.kind === 'delete' ? 'Remove ' : c.kind === 'add' ? 'Add ' : 'Update ') + c.path.split('/')[2] + ' ' + m[1] + ' results';
      else if (c.path === PEOPLE || /^data\/people\//.test(c.path)) t = 'Update competitors';
      else if (c.path === MEMBERSHIP_NUMBERS) t = 'Update private competitor numbers';
      else if (c.path === PREPARATION) t = 'Update private rally preparation';
      else if (c.path === SITE) t = 'Update site info';
      else if ((m = c.path.match(/seasons\/(\d+)\/season\.json$/))) t = (c.kind === 'add' ? 'Add ' : 'Update ') + m[1] + ' season settings';
      else if (/\/docs\//.test(c.path)) t = 'Update documents';
      if (t && !seen[t]) { seen[t] = 1; parts.push(t); }
    });
    var msg = parts.join('; '); return msg.length > 72 ? parts[0] + ' and ' + (parts.length - 1) + ' more change' + (parts.length > 2 ? 's' : '') : (msg || 'Update results data');
  }
  function publicationReview() {
    var list = changes(), privateOnly = privateOnlyChanges(list), errors = [], warnings = [];
    if (!list.length && A.empty) return { list: list, errors: errors, warnings: warnings, people: [],
      privateOnly: privateOnly, unresolvedEntries: [] };
    publishIssues().forEach(function (i) {
      if (i.level === 'error') errors.push(label(i.path) + ': ' + i.msg);
      if (i.level === 'warn') warnings.push(label(i.path) + ': ' + i.msg);
    });
    if (!privateOnly) legacyPublicTimingConflicts().forEach(function (conflict) { errors.push(conflict); });
    years().forEach(function (y) { try { model(y); } catch (e) { errors.push(y + ' season can\'t be calculated: ' + e.message); } });
    var people = withoutAutomaticPeople(list) ? [] : legacyUnknownNames().map(function (name) {
      var similar = E.similarNames(name, peopleDoc());
      return { name: name, similar: similar[0] || '' };
    });
    return { list: list, errors: errors, warnings: warnings, people: people, privateOnly: privateOnly,
      unresolvedEntries: withoutAutomaticPeople(list) ? [] : knownNames('entries') };
  }
  function viewPublish() {
    var review = publicationReview(), list = review.list, unknown = legacyUnknownNames(), entryUnknown = knownNames('entries');
    var privatePreparationOnly = list.length === 1 && list[0].path === PREPARATION;
    var privateNumbersOnly = list.length === 1 && list[0].path === MEMBERSHIP_NUMBERS;
    var privateOnly = review.privateOnly;
    var suppressAutomaticPeople = withoutAutomaticPeople(list);
    var html = pageHead(A.mode === 'live' ? esc(A.user.email) : 'Demo mode', 'Review &amp; publish', A.mode === 'live' ?
      (privatePreparationOnly ? 'Saving records this private preparation in History without changing the public website.' :
        privateOnly ? 'Saving records these private changes in History without changing the public website.' :
        'Publishing saves everything below in one step, refreshes the public copy the website reads and records it in the History.') :
      'In demo mode publishing only shows what would be saved.');
    if (A.lastCommit) {
      html += '<div class="callout good"><div><b>' + (A.lastCommit.demo ? 'Demo: ' + A.lastCommit.files + ' change' + (A.lastCommit.files === 1 ? '' : 's') + ' would have been saved.' : 'Published ' + A.lastCommit.files + ' change' + (A.lastCommit.files === 1 ? '' : 's') + '.') + '</b> ' +
        (A.lastCommit.demo ? '' : A.lastCommit.privatePreparationOnly ? 'This preparation is private; the public site is unchanged.' :
          A.lastCommit.privateOnly ? 'These changes are private; the public site is unchanged.' :
          'The public site shows it now; refresh the page if it\'s already open. <a href="../#/' + A.year + '" target="_blank" rel="noopener">Open the site ↗</a>') + '</div></div>';
    }
    if (!list.length && !unknown.length && !entryUnknown.length && !pendingTiming()) return html + '<div class="card empty"><h2>Nothing to publish</h2><p>Changes you make in the other sections collect here until you publish them.</p></div>';
    var errors = review.errors, warns = review.warnings;
    if (!suppressAutomaticPeople) html += entryIdentityNotice();
    html += '<div class="card"><h3>' + list.length + ' change' + (list.length === 1 ? '' : 's') + '</h3><div class="changes">' + list.map(function (c) {
      var kind = { add: 'New', update: 'Changed', 'delete': 'Removed' }[c.kind];
      var body = '';
      if (!c.binary) { var d = diffLines(c.before || '', c.kind === 'delete' ? '' : c.text); body = '<pre class="diff">' + d.slice(0, 500).map(function (l) { return '<span class="' + (l.t === '+' ? 'add' : l.t === '-' ? 'del' : l.t === '~' ? 'gap' : '') + '">' + (l.t === '~' ? '' : l.t + ' ') + esc(l.s) + '</span>'; }).join('\n') + (d.length > 500 ? '\n…' : '') + '</pre>'; }
      else body = '<p class="small muted">' + (c.kind === 'delete' ? 'Photo removed.' : 'Photo uploaded (' + Math.round(c.b64.length * 0.75 / 1024) + ' KB).') + '</p>';
      return '<details class="chg-item"><summary><span class="badge ' + (c.kind === 'delete' ? 'prov' : 'final') + '">' + kind + '</span> <b>' + esc(label(c.path)) + '</b></summary>' + body + '</details>';
    }).join('') + '</div></div>';
    if (unknown.length && !suppressAutomaticPeople) html += '<div class="callout"><div><b>Also adding ' + unknown.length + ' new competitor' + (unknown.length === 1 ? '' : 's') + ':</b> ' + unknown.map(function (n) { var like = E.similarNames(n, peopleDoc()); return esc(n) + (like.length ? ' <span class="small">(looks like existing <b>' + esc(like[0]) + '</b>: if it\'s the same person, add this spelling under Competitors → ' + esc(like[0]) + ' → Also printed as)</span>' : ''); }).join('; ') + '.</div></div>';
    if (errors.length) html += '<div class="callout bad"><div><b>Fix these before publishing:</b><ul>' + errors.map(function (e) { return '<li>' + esc(e) + '</li>'; }).join('') + '</ul></div></div>';
    else if (warns.length) html += '<div class="callout warn"><div>' + warns.length + ' check' + (warns.length === 1 ? '' : 's') + ' to review — they don\'t stop publishing.<details><summary>Show checks</summary><ul>' + warns.map(function (w) { return '<li>' + esc(w) + '</li>'; }).join('') + '</ul></details></div></div>';
    var ms = timingHistoryMessage() || (A.pubMsg != null ? A.pubMsg : autoMessage(list));
    if (hasPrivateMembershipNumbers()) html += '<div class="callout warn"><div>This publication/backup contains admin-only MSA/RS numbers in protected working data and History; do not copy them into public records or external tools.</div></div>';
    html += '<div class="card"><div class="form-grid">' + fld('Describe this change (saved in the history)', input(function (v) { A.pubMsg = v; }, ms,
      'id="pubMsg" maxlength="200"' + (timingHistoryMessage() ? ' readonly' : '')),
      timingHistoryMessage() ? 'Reviewed change reasons are bound to this publication and cannot be removed.' : '', 'span3') + '</div><div class="actions">' +
      btn(async function () {
        if (errors.length) throw new Error('Fix the errors listed above first.');
        var msg = (timingHistoryMessage() || (A.pubMsg != null ? A.pubMsg : ms)).trim() || 'Update results data';
        try { A.lastCommit = await publish(msg); }
        catch (e) {
          if (e.conflict) { A.conflict = e.message; render(); return; }
          throw e;
        }
        A.pubMsg = null; A.undoMsg = null; A.conflict = null; toast(A.lastCommit.demo ? 'Demo: nothing was saved.' : 'Published.', 'good'); render();
      }, A.mode === 'live' ? (privatePreparationOnly ? 'Save private preparation' :
        privateNumbersOnly ? 'Save private numbers' : privateOnly ? 'Save private changes' : 'Publish to the website') : 'Publish (demo)', 'primary', (errors.length ? 'disabled ' : '') + 'id="pubGo"') +
      btn(function () { if (!window.confirm('Throw away all unpublished changes?')) return; return reload(); }, 'Discard all changes', 'ghost', 'id="discardBtn"') +
      btn(async function () { download('nr-rally-backup-' + new Date().toISOString().slice(0, 10) + '.json', await backupText()); }, 'Download a backup (includes these changes)', 'ghost') + '</div></div>';
    if (A.conflict) html += '<div class="callout bad"><div><b>' + esc(A.conflict) + '</b> Publishing now would overwrite their work. Download a backup (it includes your changes), reload to get the latest version, then make your edits again. ' + btn(function () { if (window.confirm('Reload the latest data and lose your unpublished changes?')) { A.conflict = null; return reload(); } }, 'Reload the latest data', 'tiny', 'id="reloadBtn"') + '</div></div>';
    return html;
  }
  async function reload() {
    var version = sessionVersion, user = A.user;
    if (A.mode === 'live') await liveLoad(version, user); else if (A.mode === 'demo') await demoLoad(version, user); else throw new Error('Sign in again to reload.');
    A.imp = null; A.open = {}; A.pubMsg = null; A.undoMsg = null; A.rsTimingDrafts = {};
    A.nrTimingDrafts = {}; A.nrStageInputs = {}; A.rsLinkDrafts = {};
    A.timingReasons = []; A.timingReasonDrafts = {}; A.v2Revision = null; A.v2Resume = null; A.v2ProfileGuard = false; A.v2PhotoGuard = false; A.v2SiteGuard = false;
    toast('Reloaded the latest data.', 'good'); if (A.empty) go('#/import'); else render();
  }

  /* ------------------------------------------------------------------ boot */
  (async function boot() {
    render();
    if (!CONFIGURED) return;
    try {
      var au = await auth(); await au.ready();
      observeAuth(au);
      if (au.user()) { ROOT.innerHTML = '<div class="signin"><div class="card signin-card"><p>Signing in…</p></div></div>'; await enter(); }
    } catch (e) { A.mode = null; signInState.err = authError(e); render(); }
  })();
})();
