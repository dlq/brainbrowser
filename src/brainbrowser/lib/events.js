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

  var unpropagated_events = ["eventmodelcleanup"];
  var outgoing = new WeakMap();

  function reaches(source, target, name) {
    var path = source.allPropagationTargets(name);
    if (path.indexOf(target) !== -1) return true;
    if (name !== "*") return false;

    // A wildcard path can continue through any named edge. From that
    // point on, only edges for the same event (or "*") can form a cycle.
    return [source].concat(path).some(function(node) {
      return Object.keys(outgoing.get(node) || {}).some(function(event) {
        return event !== "*" && node.allPropagationTargets(event).indexOf(target) !== -1;
      });
    });
  }

  BrainBrowser.events = {
    
    unpropagatedEvent: function(event_name) {
      unpropagated_events.push(event_name);
    },

    /**
    * @doc function
    * @name BrainBrowser.events:addEventModel
    * @param {object} object Any JavaScript object.
    *
    * @description
    * Add event model methods to the object passed as argument.
    * ```js
    * BrainBrowser.events.addEventModel(object);
    * ```
    */
    /**
    * @doc object
    * @name BrainBrowser.events:error
    *
    * @description
    * Triggered when an error of some sort has occured. The error message, if any,
    * is passed in **event.message**.
    *
    * ```js
    *    BrainBrowser.events.addEventListener("error", function(event) {
    *      console.log(event.message);
    *    });
    * ```
    *
    */
    addEventModel: function(object) {
      var event_listeners = Object.create(null);
      var propagated_events = Object.create(null);
      var detach = new Map();
      var disposed = false;
      outgoing.set(object, propagated_events);

      /**
      * @doc function
      * @name BrainBrowser.Event Model:addEventListener
      * @param {string} event\_name The event name.
      * @param {function} callback The event handler.
      * @returns {function} Unsubscribe this registration, safe to call repeatedly.
      *
      * @description
      * Add an event handler to handle event **event\_name**.
      * ```js
      * listening_object.addEventListener("my-event", function(event) {
      *   // Handle event.
      * });
      * ```
      *
      * The event object passed to the hanlder is the object passed to **triggerEvent()**,
      * with two default properties that will always be set by the system:
      * * **event.name**: the type of event that was triggered.
      * * **event.target**: the object that triggered the event.
      * 
      *
      * Note that "*" can be given as the **event\_name** to add a handler to any
      * event that is trigger on the object. The actual name of the triggered event
      * will be passed in **event.name**.
      */
      object.addEventListener = function(event_name, callback) {
        if (disposed) return function() {};
        var list = event_listeners[event_name] || (event_listeners[event_name] = []);
        var entry = { callback: callback };
        list.push(entry);
        return function unsubscribe() {
          if (!entry.callback) return;
          entry.callback = null;
          list.splice(list.indexOf(entry), 1);
          if (!list.length) delete event_listeners[event_name];
        };
      };

      // Plain eventmodelcleanup historically leaves the object reusable.
      // Permanent disposal additionally releases outgoing and local handlers.
      object.disposeEventModel = function() {
        if (disposed) return;
        disposed = true;
        outgoing.set(object, null);
        object.triggerEvent("eventmodelcleanup");
        detach.forEach(function(unsubscribe) { unsubscribe(); });
        detach.clear();
        propagated_events = Object.create(null);
        Object.keys(event_listeners).forEach(function(name) {
          event_listeners[name].forEach(function(entry) { entry.callback = null; });
          delete event_listeners[name];
        });
      };

      /**
      * @doc function
      * @name BrainBrowser.Event Model:triggerEvent
      * @param {string} event\_name The event name. 
      *
      * @description
      * Trigger all handlers associated with event **event\_name**.
      * Any properties on the object passed as second argument will be added
      * to the event object passed to the event handler.
      * ```js
      * trigger_object.triggerEvent("my-event", { event_property: "Some info."});
      * ```
      */
      object.triggerEvent = function(event_name, event) {
        if (disposed && event_name !== "eventmodelcleanup") return;
        var target = this;
        // Capture named, wildcard and outgoing subscriptions together. A
        // handler may clean up and reconnect the same target during a draw.
        var listeners = (event_listeners[event_name] || []).concat(
          event_name !== "*" && event_listeners["*"] || []
        );
        var routes = object.directPropagationTargets(event_name).map(function(other) {
          return { target: other, subscription: detach.get(other) };
        });

        event = event || {};
        event.name = event_name;
        event.target = target;

        listeners.forEach(function(entry) {
          if (entry.callback) callHandler(entry.callback, event);
        });

        if (disposed) return;
        if (unpropagated_events.indexOf(event_name) === -1) {

          routes.forEach(function(route) {
            if (detach.get(route.target) === route.subscription) {
              route.target.triggerEvent.call(target, event_name, event);
            }
          });

          if (routes.length === 0 && object !== BrainBrowser.events) {
            BrainBrowser.events.triggerEvent.call(target, event_name, event);
          }
        }
      };

      /**
      * @doc function
      * @name BrainBrowser.Event Model:propagateEventTo
      * @param {string} event\_name The event name.
      * @param {object} other The object to propagate events to. 
      *
      * @description
      * Propagate any events triggered on this object to the object given as
      * argument.
      * ```js
      * source_object.propagateEventTo("my-event", target_object);
      * ```
      *
      * Note that "*" can be given as the **event\_name** to propagate all
      * events to the target object.
      *
      * **IMPORTANT:** There is a risk of memory leaks when propagating events
      * as the source object will maintain a reference to the target object,
      * preventing it from being garbage collected. To avoid this, trigger the
      * the **eventmodelcleanup** event on the target object when it will no longer
      * be used. This will remove all event model references to it.
      * ```js
      * target_object.triggerEvent("eventmodelcleanup");
      * ```
      */
      object.propagateEventTo = function(event_name, other) {
        if (!BrainBrowser.utils.isFunction(other.allPropagationTargets)) {
          throw new Error("Propagation target doesn't seem to have an event model.");
        }

        if (disposed || outgoing.get(other) === null) return;
        if (other === object || object === BrainBrowser.events || reaches(other, object, event_name)) {
          throw new Error("Propagating event '" + event_name + "' would cause a cycle.");
        }

        propagated_events[event_name] = propagated_events[event_name] || [];

        if (!detach.has(other)) {
          detach.set(other, other.addEventListener("eventmodelcleanup", function() {
            object.stopPropagatingTo(other);
          }));
        }

        if (propagated_events[event_name].indexOf(other) === -1) {
          propagated_events[event_name].push(other);
        }

      };

      /**
      * @doc function
      * @name BrainBrowser.Event Model:propagateEventFrom
      * @param {string} event\_name The event name.
      * @param {object} other The object to propagate events from. 
      *
      * @description
      * Propagate any events triggered on the object given as
      * argument to this object. 
      * ```js
      * target_object.propagateEventFrom("my-event", source_object);
      * ```
      *
      * Note that "*" can be given as the **event\_name** to propagate all
      * events to from the source object.
      *
      * **IMPORTANT:** There is a risk of memory leaks when propagating events
      * as the source object will maintain a reference to the target object,
      * preventing it from being garbage collected. To avoid this, trigger the
      * the **eventmodelcleanup** event on the target object when it will no longer
      * be used. This will remove all event model references to it.
      * ```js
      * target_object.triggerEvent("eventmodelcleanup");
      * ```
      */
      object.propagateEventFrom = function(event_name, other) {
        other.propagateEventTo(event_name, object);
      };

      /**
      * @doc function
      * @name BrainBrowser.Event Model:stopPropagatingTo
      * @param {object} other The object to cancel propagations to. 
      *
      * @description
      * Cancel all propagations to the object given as argument.
      *
      * ```js
      * source_object.stopPropagatingTo(target_object);
      * ```
      */
      object.stopPropagatingTo = function(other) {
        var unsubscribe = detach.get(other);
        if (unsubscribe) unsubscribe();
        detach.delete(other);
        Object.keys(propagated_events).forEach(function(event_name) {
          propagated_events[event_name] = propagated_events[event_name].filter(function(target) { return target !== other; });
        });
      };

      /**
      * @doc function
      * @name BrainBrowser.Event Model:directPropagationTargets
      * @param {string} event\_name The event name.
      *
      * @returns {array} List of objects this object directly propagates **event\_name** to.
      *
      * @description
      * Return an array of all objects this object directly propagates **event\_name** to.
      *
      * ```js
      * object.directPropagationTargets("my-event");
      * ```
      *
      */
      object.directPropagationTargets = function(event_name) {
        var propagation_targets = [];
        var event_names = event_name === undefined ? Object.keys(propagated_events) : [event_name, "*"];
        
        event_names.forEach(function(event_name) {
          var targets = propagated_events[event_name] || [];
          targets.forEach(function(other) {
            if (propagation_targets.indexOf(other) === -1) {
              propagation_targets.push(other);
            }
          });
        });

        return propagation_targets;
      };

      /**
      * @doc function
      * @name BrainBrowser.Event Model:allPropagationTargets
      * @param {string} event\_name The event name.
      *
      * @returns {array} List of all objects this object propagates **event\_name** to.
      *
      * @description
      * Return an array of all objects this object propagates **event\_name**
      * to including those triggered recursively.
      *
      * ```js
      * object.allPropagationTargets("my-event");
      * ```
      *
      */
      object.allPropagationTargets = function(event_name) {
        // Different event names may have reciprocal routes. Visit each
        // node once even when listing routes for all names together.
        var seen = new Set([object]);
        seen.forEach(function(source) {
          source.directPropagationTargets(event_name).forEach(function(target) { seen.add(target); });
        });
        seen.delete(object);
        return Array.from(seen);
      };
    }
  };

  BrainBrowser.events.addEventModel(BrainBrowser.events);

  // Call an event handler with protections against exceptions.
  function callHandler(callback, event) {
    try {
      callback.call(event.target, event);
    } catch (exception) {
      console.error("Error in event handler for: ", event.name);
      console.error(exception);
    }
  }
})();
