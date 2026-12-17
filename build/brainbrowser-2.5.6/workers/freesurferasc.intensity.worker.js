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
(function(){"use strict";self.addEventListener("message",function(e){var t;try{t=r(e.data.data)}catch(r){self.postMessage({error:true,error_message:"Invalid FreeSurfer ASCII intensity data."});return}self.postMessage(t,[t.values.buffer])});function r(r){if(typeof r!=="string")throw new TypeError;var e=/[^\r\n]+/g;var t=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;var a=0,n=Infinity,i=-Infinity;r=r.trim();while(e.test(r))a++;if(!a)throw new RangeError;function s(r){if(!t.test(r))throw new TypeError;var e=Math.fround(Number(r));if(!Number.isFinite(e))throw new RangeError;return e}var o=new Float32Array(a).fill(NaN);for(var f=0;f<a;f++){var u=e.exec(r)[0].trim().split(/\s+/,6);if(u.length!==5||!/^\d+$/.test(u[0]))throw new TypeError;var v=Number(u[0]);if(v>=a||!Number.isNaN(o[v]))throw new RangeError;for(var w=1;w<4;w++)s(u[w]);var d=s(u[4]);o[v]=d;n=Math.min(n,d);i=Math.max(i,d)}return{values:o,min:n,max:i}}})();
