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

  function aborted(options) {
    return !!(options.signal && options.signal.aborted);
  }

  // Release the active transport before a host callback can abort or retry.
  // A synchronous start failure never produces a loadend event.
  function start(request, options, message, run) {
    var signal = options.signal;
    var pending = true;
    function finish() {
      if (!pending) return false;
      pending = false;
      if (signal) signal.removeEventListener("abort", abort);
      request.onload = request.onerror = null;
      if (request.onreadystatechange) request.onreadystatechange = null;
      return true;
    }
    function abort() {
      if (finish()) request.abort();
    }
    if (aborted(options)) return;
    if (signal) signal.addEventListener("abort", abort);
    try {
      run(finish);
    } catch (error) {
      if (!finish()) throw error;
      requestFailed(options, message);
    }
  }

  function checkLimit(limit) {
    if (!Number.isSafeInteger(limit) || limit < 0) throw new RangeError("Invalid decoded byte limit");
  }

  function decodeFile(buffer, limit) {
    var bytes = new Uint8Array(buffer);
    var gzip = bytes[0] === 31 && bytes[1] === 139;
    var zlib = (bytes[0] & 15) === 8 && bytes[0] < 128 && (bytes[0] * 256 + bytes[1]) % 31 === 0;
    if (gzip || zlib) return loader.inflate(bytes, limit).buffer;
    if (limit !== undefined) {
      checkLimit(limit);
      if (buffer.byteLength > limit) throw new RangeError("File exceeds byte limit");
    }
    return buffer;
  }

  // These notifications reach page-wide listeners. Never include a URL,
  // status text, response body or decoder exception in a public error.
  function requestFailed(options, message, notifyHost) {
    return reportError(options, new Error(message), notifyHost, true);
  }

  // Either page-wide listener can abort the load and start a replacement.
  function reportError(options, error, notifyHost, throwUnhandled) {
    if (aborted(options)) return;
    BrainBrowser.events.triggerEvent("error", { message: error.message });
    if (notifyHost && !aborted(options)) {
      document.dispatchEvent(new CustomEvent("failedToLoad", { detail: { message: error.message } }));
    }
    if (aborted(options)) return;
    if (typeof options.onError === "function") return options.onError(error);
    if (throwUnhandled) throw error;
  }

  var loader = BrainBrowser.loader = {
    // Decode an exact view, enforcing the output ceiling before appending
    // each chunk. Never reinterpret a corrupt stream as uncompressed voxels.
    inflate: function(bytes, max_bytes) {
      var limit = max_bytes === undefined ? 1024 * 1024 * 1024 : max_bytes;
      checkLimit(limit);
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
    *   Use **onError** to handle download or decode errors locally. Set
    *   **maxDecodedBytes** to limit binary responses after decompression.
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
      if (aborted(options)) return;
      var request;
      var filename = url.split(/[?#]/, 1)[0].split("/").pop();

      try {
        request = new XMLHttpRequest();
        request.open("GET", url);
        if (options.result_type === "arraybuffer") request.responseType = "arraybuffer";
      } catch (error) {
        return requestFailed(options, "Unable to open URL.");
      }

      start(request, options, "Unable to load URL.", function(finish) {
        request.onreadystatechange = function() {
          if (request.readyState !== 4 || !finish() || loader.checkCancel(options)) return;
          var status = request.status;
          if (!(status >= 200 && status < 300 || status === 304)) {
            return requestFailed(options, status ? "Unable to load URL (HTTP " + status + ")." : "Unable to load URL.");
          }
          try {
            var response = request.response;
            if (options.result_type === "arraybuffer") response = decodeFile(response, options.maxDecodedBytes);
            callback(response, filename, options);
          } catch (error) {
            // Retain the failedToLoad notification used by CBRAIN.
            requestFailed(options, "Unable to process downloaded data.", true);
          }
        };
        request.send();
      });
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
    *   Use **onError** to handle read or decode errors locally. Set
    *   **maxDecodedBytes** to limit raw or decompressed bytes.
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
      if (aborted(options)) return;
      var file = file_input.files[0];
      if (!file) {
        if (options.onError) options.onError(new Error("No file selected."));
        return;
      }
      var reader;
      try {
        reader = new FileReader();
      } catch (error) {
        return requestFailed(options, "Unable to read file.");
      }
      start(reader, options, "Unable to read file.", function(finish) {
        reader.onload = function() {
          if (!finish() || loader.checkCancel(options)) return;
          var result;
          try {
            result = decodeFile(reader.result, options.maxDecodedBytes);
          } catch (error) {
            return reportError(options, error);
          }
          try {
            callback(options.result_type === "arraybuffer" ? result : new TextDecoder().decode(result),
                     file.name, options);
          } catch (error) {
            requestFailed(options, "Unable to process file data.");
          }
        };
        reader.onerror = function() {
          if (!finish() || loader.checkCancel(options)) return;
          reportError(options, new Error("Unable to read file."));
        };
        reader.readAsArrayBuffer(file);
      });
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

      if (aborted(options)) return true;
      var test = options.test;
      var cleanup = options.cleanup;
      if (!test || !test()) return aborted(options);
      if (cleanup) cleanup();
      return true;
    }

  };

})();
