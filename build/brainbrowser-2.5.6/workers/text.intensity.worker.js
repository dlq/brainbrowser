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
/* BrainBrowser v2.5.6 · Tarek Sherif, Nicolas Kassis, Paul Mougel and contributors */
(function(){"use strict";self.addEventListener("message",function(r){var t;try{t=e(r.data.data)}catch(e){self.postMessage({error:true,error_message:"Invalid text intensity data."});return}self.postMessage(t,[t.values.buffer])});function e(e){if(typeof e!=="string")throw new TypeError;var r=/\S+/g;var t=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;var a=0,n=Infinity,i=-Infinity;while(r.test(e))a++;if(!a)throw new RangeError;var s=new Float32Array(a);for(var o=0;o<a;o++){var f=r.exec(e)[0];if(!t.test(f))throw new TypeError;s[o]=Number(f);if(!Number.isFinite(s[o]))throw new RangeError;n=Math.min(n,s[o]);i=Math.max(i,s[o])}return{values:s,min:n,max:i}}})();
