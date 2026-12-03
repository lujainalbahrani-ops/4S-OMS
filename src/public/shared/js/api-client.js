/* Shared API client for admin pages (plain browser script, no modules).
   - Same-origin fetch; the session cookie is sent automatically (no tokens in JS).
   - Parses the standard envelope { success, data } / { success:false, code, message }.
   - Only HTTP 401 is treated as "signed out". */
(function (global) {
  "use strict";

  function ApiError(status, body) {
    var message = (body && body.message) || "Request failed (" + status + ")";
    var err = new Error(message);
    err.name = "ApiError";
    err.status = status;
    err.code = body && body.code;
    err.errors = body && body.errors;
    err.data = body && body.data;
    err.requestId = body && body.requestId;
    return err;
  }

  async function request(method, path, options) {
    var opts = options || {};
    var headers = { Accept: "application/json" };
    var body;
    if (opts.json !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(opts.json);
    } else if (opts.formData) {
      body = opts.formData; // browser sets the multipart boundary
    } else if (opts.file) {
      // Raw file upload (Excel imports): the bytes as the body, the name in a header.
      headers["Content-Type"] = "application/octet-stream";
      headers["X-File-Name"] = encodeURIComponent(opts.file.name || "upload");
      body = opts.file;
    }
    // Extra request headers (e.g. the legacy import's choices, sent with a raw file body).
    if (opts.headers) Object.keys(opts.headers).forEach(function (k) { headers[k] = opts.headers[k]; });

    var response;
    try {
      response = await fetch(path, {
        method: method,
        headers: headers,
        body: body,
        credentials: "same-origin",
        cache: "no-store",
        signal: opts.signal,
      });
    } catch (networkError) {
      var err = new Error("Network error - the server could not be reached.");
      err.name = "ApiError";
      err.status = 0;
      err.code = "NETWORK_ERROR";
      throw err;
    }

    var payload = null;
    var type = response.headers.get("content-type") || "";
    if (type.indexOf("application/json") !== -1) {
      try {
        payload = await response.json();
      } catch (parseError) {
        payload = null;
      }
    }

    if (response.status === 401) {
      global.dispatchEvent(new CustomEvent("its:unauthorized"));
    }
    if (!response.ok) throw ApiError(response.status, payload);
    return payload ? payload.data : null;
  }

  global.ItsApi = {
    get: function (path, opts) {
      return request("GET", path, opts);
    },
    post: function (path, json, opts) {
      return request("POST", path, Object.assign({}, opts, { json: json }));
    },
    patch: function (path, json, opts) {
      return request("PATCH", path, Object.assign({}, opts, { json: json }));
    },
    put: function (path, json, opts) {
      return request("PUT", path, Object.assign({}, opts, { json: json }));
    },
    uploadFile: function (path, file, opts) {
      return request("POST", path, Object.assign({}, opts, { file: file }));
    },
    del: function (path, opts) {
      return request("DELETE", path, opts);
    },
    upload: function (path, formData, opts) {
      return request("POST", path, Object.assign({}, opts, { formData: formData }));
    },
    request: request,
  };
})(window);
