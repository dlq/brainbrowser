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
* Author: Nicolas Kassis
* Author: Tarek Sherif <tsherif@gmail.com> (http://tareksherif.ca/)
*/

(function() {
  "use strict";

  /**
  * @doc function
  * @name BrainBrowser.static methods:createTreeStore
  * @returns {object} Tree store object.
  * 
  * @description
  * Factory function to create a flexible tree storage abstract data type.
  * ```js
  * BrainBrowser.createTreeStore();
  * ```
  */
  BrainBrowser.createTreeStore = function() {

    var tree = {};

    function lookup(keys, remove) {
      var subtree = tree;
      if (!keys.length) return remove ? null : tree;
      for (var i = 0; i < keys.length; i++) {
        var key = keys[i];
        if (!isBranch(subtree) || !owns(subtree, key)) return null;
        var value = subtree[key];
        if (remove && i === keys.length - 1) delete subtree[key];
        subtree = value;
      }
      return subtree === undefined ? null : subtree;
    }

    return {

      /**
      * @doc function
      * @name BrainBrowser.tree store:set
      * @param {multiple} keys Keys that indicate the path to the node of the tree where to store the value.
      * @param {any} value Final argument given is the value to be stored.
      *
      * @description
      * Store a value in a tree structure of arbitrary arity.
      *
      * ```js
      * var ts = BrainBrowser.createTreeStore();
      * ts.set(x, y, z, "Some text about this point.");
      * ts.set("annotations", x, y, z, { image: "brain.png", article: "paper.pdf" });
      * ```
      *
      */
      set: function() {
        var value = arguments[arguments.length - 1];
        var keys = Array.prototype.slice.call(arguments, 0, arguments.length - 1);
        var subtree = tree;

        for (var i = 0; i < keys.length - 1; i++) {
          var key = keys[i];
          var child = owns(subtree, key) ? subtree[key] : undefined;
          if (child === undefined) {
            child = {};
            write(subtree, key, child);
          } else if (!isBranch(child)) {
            var error_message = "Hash key '[" + keys.slice(0, i + 1).join("][") +
              "]' has already been set to a non-object value.\n" +
              "Cannot set '[" + keys.join("][") + "]'";

            if (BrainBrowser.events) BrainBrowser.events.triggerEvent("error", { message: error_message });
            throw new Error(error_message);
          }
          subtree = child;
        }

        write(subtree, keys[i], value);
      },

      /**
      * @doc function
      * @name BrainBrowser.tree store:get
      * @param {multiple} keys Keys that indicate the path to the node of the tree from which to retrieve the value.
      *
      * @returns {any} The value stored at the node (or **null** if it doesn't exist).
      *
      * @description
      * Retrieve a configuration parameter.
      *
      * ```js
      * var ts = BrainBrowser.createTreeStore();
      * ts.set(x, y, z, "Some text about this point.");
      * ts.get(x, y, z); // => returns "Some text about this point."
      * ```
      *
      */
      get: function() {
        return lookup(arguments, false);
      },

      /**
      * @doc function
      * @name BrainBrowser.tree store:remove
      * @param {multiple} keys Keys that indicate the  path to the node to remove.
      *
      * @returns {any} The value stored at the node (or **null** if it doesn't exist).
      *
      * @description
      * Remove a node from the tree store.
      *
      * ```js
      * var ts = BrainBrowser.createTreeStore();
      * ts.set(x, y, z, "Some text about this point.");
      * ts.get(x, y, z); // => returns "Some text about this point."
      * ts.remove(x, y, z); 
      * ts.get(x, y, z); // => returns **null**
      * ```
      *
      */
      remove: function() {
        return lookup(arguments, true);
      },

      /**
      * @doc function
      * @name BrainBrowser.tree store:reset
      * @param {object} new_tree (Optional) new tree object to set this tree store to.
      *
      * @description
      * Reset the tree to the object given as **new_tree**. If no argument is given, the
      * tree store is cleared.
      *
      * ```js
      * var ts = BrainBrowser.createTreeStore();
      * ts.reset({ x: { y: "z" } });
      * ```
      *
      */
      reset: function(new_tree) {
        tree = isBranch(new_tree) ? new_tree : {};
      },

      /**
      * @doc function
      * @name BrainBrowser.tree store:forEach
      * @param {number} depth The depth at which to iterate.
      * @param {function} callback Callback function to which
      * the tree nodes will be passed.
      *
      * @description
      * Iterate over tree nodes at a certain depth
      * and pass them to a callback function.
      * ```js
      * var ts = BrainBrowser.createTreeStore();
      * ts.reset({ x: { a: "z" , b: "y"} });
      * ts.forEach(2, function(node) {  // => prints "z" and "y"
      *  console.log(node);
      * }); 
      * ```
      */
      forEach: function(depth, callback) {
        depth = depth > 0 ? depth : 1;
        
        forEach(tree, 1, depth, callback);
      }
    };

  };

  function isBranch(value) {
    return value !== null && typeof value === "object";
  }

  function owns(node, key) {
    return Object.prototype.hasOwnProperty.call(node, key);
  }

  function write(node, key, value) {
    // Namespace objects remain ordinary objects. A new key must never
    // invoke a setter inherited from the host or Object.prototype.
    if (owns(node, key)) node[key] = value;
    else Object.defineProperty(node, key, { value: value, writable: true, enumerable: true, configurable: true });
  }

  function forEach(subtree, depth, max_depth, callback) {
    if (depth > max_depth) {
      return callback(subtree);
    }

    if (!isBranch(subtree)) return;
    Object.keys(subtree).forEach(function(key) {
      if (owns(subtree, key)) forEach(subtree[key], depth + 1, max_depth, callback);
    });
  }

})();
