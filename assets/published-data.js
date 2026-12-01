/* Read-only published Firestore data and the existing public scoring model. */
(function (root) {
  'use strict';
  function error(kind, message) {
    var value = new Error(message);
    value.kind = kind;
    return value;
  }
  function create(options) {
    var projectId = options.projectId, engine = options.engine, request = options.fetch;
    var base = projectId ? 'https://firestore.googleapis.com/v1/projects/' +
      encodeURIComponent(projectId) + '/databases/(default)/documents/public/' : '';
    function read(id) {
      if (!base) return Promise.reject(error('setup', 'This site isn\'t connected to its results database yet (assets/firebase-config.js is empty).'));
      if (id === 'site' && options.sitePromise) return options.sitePromise;
      return request(base + encodeURIComponent(id), { cache: 'no-store' }).then(function (response) {
        if (response.status === 404) return null;
        if (!response.ok) throw error('down', 'The results database returned ' + response.status + '.');
        return response.json();
      }, function () { throw error('down', 'The results database couldn\'t be reached.'); }).then(function (doc) {
        if (!doc) return null;
        if (!doc.fields || !doc.fields.json || typeof doc.fields.json.stringValue !== 'string')
          throw error('down', 'The published data is invalid.');
        return JSON.parse(doc.fields.json.stringValue);
      });
    }
    return {
      context: function () {
        return Promise.all([read('site'), read('people')]).then(function (data) {
          if (!data[0]) throw error('empty', 'Nothing has been published yet.');
          return { site: data[0], people: data[1] || { people: [] } };
        });
      },
      season: function (year, people) {
        if (!/^\d{4}$/.test(String(year))) return Promise.reject(error('down', 'The requested season is invalid.'));
        return read('season_' + year).then(function (bundle) {
          if (!bundle) throw error('empty', 'The ' + year + ' season hasn\'t been published yet.');
          if (!bundle.season || String(bundle.season.year) !== String(year))
            throw error('down', 'The published season does not match the requested year.');
          var model = engine.buildSeason({ season: bundle.season, rounds: bundle.rounds || {},
            people: people, publicProjection: true });
          model.entryLists = model.entryLists || [];
          model.people.forEach(function (person) { person.entries = person.entries || []; });
          model.year = +year;
          model.raw = bundle.season;
          return model;
        });
      }
    };
  }
  var api = { create: create };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NRPublishedData = api;
})(typeof window !== 'undefined' ? window : globalThis);
