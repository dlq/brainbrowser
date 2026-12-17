/*
* BrainBrowser: Web-based Neurological Visualization Tools
* (https://brainbrowser.cbrain.mcgill.ca)
*
* Copyright (C) 2011
* The Royal Institution for the Advancement of Learning
* McGill University
*
* This program is free software: you can redistribute it and/or modify
* it under the terms of the GNU Affero General Public License as
* published by the Free Software Foundation, either version 3 of the
* License, or (at your option) any later version.
*
* This program is distributed in the hope that it will be useful,
* but WITHOUT ANY WARRANTY; without even the implied warranty of
* MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
* GNU Affero General Public License for more details.
*
* You should have received a copy of the GNU Affero General Public License
* along with this program.  If not, see <http://www.gnu.org/licenses/>.
*/

/*
* Author: Tarek Sherif <tsherif@gmail.com> (http://tareksherif.ca/)
*/

(function() {
  "use strict";

  // XHR and FileReader both signal loadend after success, failure or abort.
  // Attaching before starting also handles synchronous exceptions from send().
  function start(request, signal, run) {
    if (!signal) return run();
    if (signal.aborted) return;
    function abort() { request.abort(); }
    function release() { signal.removeEventListener("abort", abort); }
    signal.addEventListener("abort", abort, { once: true });
    request.addEventListener("loadend", release, { once: true });
    try {
      run();
    } catch (error) {
      release();
      throw error;
    }
  }

  function decodeFile(buffer, limit) {
    var bytes = new Uint8Array(buffer);
    var gzip = bytes[0] === 31 && bytes[1] === 139;
    var zlib = (bytes[0] & 15) === 8 && bytes[0] < 128 && (bytes[0] * 256 + bytes[1]) % 31 === 0;
    if (gzip || zlib) return loader.inflate(bytes, limit).buffer;
    if (limit !== undefined && buffer.byteLength > limit) throw new RangeError("File exceeds byte limit");
    return buffer;
  }

  // These notifications reach page-wide listeners. Never include a URL,
  // status text, response body or decoder exception in a public error.
  function requestFailed(options, message, notifyHost) {
    BrainBrowser.events.triggerEvent("error", { message: message });
    if (notifyHost) {
      document.dispatchEvent(new CustomEvent("failedToLoad", { detail: { message: message } }));
    }
    var error = new Error(message);
    if (typeof options.onError === "function") return options.onError(error);
    throw error;
  }

  var loader = BrainBrowser.loader = {
    // Decode an exact view, enforcing the output ceiling before appending
    // each chunk. Never reinterpret a corrupt stream as uncompressed voxels.
    inflate: function(bytes, max_bytes) {
      var limit = max_bytes === undefined ? 1024 * 1024 * 1024 : max_bytes;
      if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError("Invalid decoded byte limit");
      var codec = new pako.Inflate({ chunkSize: Math.min(65536, limit + 1) });
      var total = 0;
      var append = codec.onData;
      codec.onData = function(chunk) {
        total += chunk.byteLength;
        if (total > limit) throw new RangeError("Decoded data exceeds byte limit");
        append.call(codec, chunk);
      };
      if (!codec.push(bytes, true) || codec.err || !codec.ended) {
        throw new Error("Invalid or incomplete compressed data");
      }
      return codec.result;
    },


    /**
    * @doc function
    * @name BrainBrowser.loader:loadFromURL
    * @param {string}  url URL to send the request to.
    * @param {function} callback Function to call if the request is successful. The
    *   callback will receive the following information as arguments:
    *
    * * The response from the server.
    * * The last URL path component, without the query or fragment.
    * * Any options that were passed to loadFromURL
    *
    * @param {object} options Supply an optional cancellation **signal** and **result_type**,
    *   which can be set to **text** or **arraybuffer** (default is **text**).
    *   Use **onError** to handle download or decode errors locally.
    *
    * @description
    * Fetch data from a URL and pass the results to a callback.
    * ```js
    * BrainBrowser.loader.loadFromURL(url, function(data) {
    *   // Parse the data.
    * });
    * ```
    */
    loadFromURL: function(url, callback, options) {
      options = options || {};
      var request = new XMLHttpRequest();
      var result_type = options.result_type;
      var status;
      var filename = url.split(/[?#]/, 1)[0].split("/").pop();

      try {
        request.open("GET", url);
      } catch (error) {
        return requestFailed(options, "Unable to open URL.");
      }

      if (result_type === "arraybuffer") {
        request.responseType = "arraybuffer";
      }

      request.onreadystatechange = function() {
        if (request.readyState === 4 && !(options.signal && options.signal.aborted)) {
          request.onreadystatechange = null;
          status = request.status;

          // Based on jQuery's "success" codes.
          if(status >= 200 && status < 300 || status === 304) {
            if (!loader.checkCancel(options)) {
              try {
                callback(request.response, filename, options);
              } catch (error) {
                // Retain the failedToLoad notification used by CBRAIN.
                requestFailed(options, "Unable to process downloaded data.", true);
              }
            }
          } else {
            requestFailed(options, status ? "Unable to load URL (HTTP " + status + ")." : "Unable to load URL.");
          }
        }
      };

      start(request, options.signal, function() { request.send(); });

    },

    /**
    * @doc function
    * @name BrainBrowser.loader:loadFromFile
    * @param {DOMElement}  file_input File input DOM object.
    * @param {function} callback Function to call if the request is successful. The
    *   callback will receive the following information as arguments:
    *
    * * The data from the file.
    * * The name of the file.
    * * Any options that were passed to loadFromFile
    *
    * @param {object} options Supply an optional cancellation **signal** and **result_type**,
    *   which can be set to **text** or **arraybuffer** (default is **text**).
    *   Use **onError** to handle read or decode errors locally.
    *
    * @description
    * Fetch data from a local file and pass the results to a callback.
    * ```js
    * BrainBrowser.loader.loadFromFile(file_input, function(data) {
    *   // Parse the data.
    * });
    * ```
    */
    loadFromFile: function(file_input, callback, options) {
      options = options || {};
      var file = file_input.files[0];
      if (options.signal && options.signal.aborted) return;
      if (!file) {
        if (options.onError) options.onError(new Error("No file selected."));
        return;
      }
      var reader = new FileReader();
      reader.onload = function() {
        if (loader.checkCancel(options)) return;
        var result;
        try {
          result = decodeFile(reader.result, options.maxDecodedBytes);
        } catch (error) {
          BrainBrowser.events.triggerEvent("error", { message: error.message });
          if (options.onError) options.onError(error);
          return;
        }
        try {
          callback(options.result_type === "arraybuffer" ? result : new TextDecoder().decode(result),
                   file.name, options);
        } catch (error) {
          requestFailed(options, "Unable to process file data.");
        }
      };
      reader.onerror = function() {
        if (options.signal && options.signal.aborted) return;
        var error = new Error("Unable to read file.");
        BrainBrowser.events.triggerEvent("error", { message: error.message });
        if (options.onError) options.onError(error);
      };
      start(reader, options.signal, function() { reader.readAsArrayBuffer(file); });
    },

    /**
    * @doc function
    * @name BrainBrowser.loader:loadColorMapFromURL
    * @param {string}  url URL to send the request to.
    * @param {function} callback Function to call if the request is successful. The
    *   callback will receive the following information as arguments:
    *
    * * The created color map object.
    * * The name of the file requested.
    * * Any options that were passed to loadColorMapFromURL
    *
    * @param {object} options Any options are passed on to the **callback** function.
    *
    * @description
    * Wrapper for loadFromURL that parses the received data into a color map object.
    * ```js
    * BrainBrowser.loader.loadColorMapFromURL(url, function(color_map) {
    *   // Manipulate color map object.
    * });
    * ```
    */
    loadColorMapFromURL: function(url, callback, options) {
      loader.loadFromURL(url, function(data, filename, options) {
        callback(BrainBrowser.createColorMap(data, options), filename, options);
      }, options);
    },


    /**
    * @doc function
    * @name BrainBrowser.loader:loadColorMapFromFile
    * @param {string}  file_input File input DOM object.
    * @param {function} callback Function to call if the request is successful. The
    *   callback will receive the following information as arguments:
    *
    * * The created color map object.
    * * The name of the file.
    * * Any options that were passed to loadColorMapFromFile
    *
    * @param {object} options Any options are passed on to the **callback** function.
    *
    * @description
    * Wrapper for loadFromFile that parses the data into a color map object.
    * ```js
    * BrainBrowser.loader.loadColorMapFromFile(file_input, function(color_map) {
    *   // Manipulate color map object.
    * });
    * ```
    */
    loadColorMapFromFile: function(file_input, callback, options) {
      loader.loadFromFile(file_input, function(data, filename, options) {
        callback(BrainBrowser.createColorMap(data, options), filename, options);
      }, options);
    },


    // Allows the loading of data to be cancelled after the request is sent
    // or processing has begun (it must happen before the model begins to be
    // loaded to the canvas though).
    // Argument 'options' should either be a function that returns 'true' if the
    // loading should be cancelled or a hash containting the test function in
    // the property 'test' and optionally, a function to do cleanup after the
    // cancellation in the property 'cleanup'.

    /**
    * @doc function
    * @name BrainBrowser.loader:checkCancel
    * @param {function|object} options If a function is given, it will be called as the
    * **test** function. If an object is passed, it can have the following
    * parameters:
    *
    * * **test** Function to test whether cancellation should occur.
    * * **cleanup** Function that will be called if **test** function evaluates to **true**.
    *
    * @returns {boolean} The result of calling the **test** function.
    *
    * @description
    * Convenience method that calls a test function, returns its result and optionally runs
    * cleanup code if it's provided.
    * ```js
    * BrainBrowser.loader.checkCancel(function() {
    *   return request_number !== current_request;
    * });
    * ```
    */
    checkCancel: function(options) {
      options = options || {};
      if (BrainBrowser.utils.isFunction(options)) {
        options = { test: options };
      }

      if (options.signal && options.signal.aborted) return true;
      var cancelTest = options.test;
      var cancelCleanup = options.cleanup;
      var cancelled = false;

      if (cancelTest && cancelTest()) {
        cancelled = true;
        if (cancelCleanup) cancelCleanup();
      }

      return cancelled;
    }

  };

})();
