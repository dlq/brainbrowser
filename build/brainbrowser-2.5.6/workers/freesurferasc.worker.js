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
(function(){"use strict";self.addEventListener("message",function(r){var t;try{t=e(r.data.data)}catch(r){self.postMessage({error:true,error_message:"Invalid FreeSurfer ASCII mesh."});return}var i=[t.vertices.buffer,t.shapes[0].indices.buffer];self.postMessage(t,i)});function r(r){var e=Number(r);if(!Number.isSafeInteger(e)||!/^\+?\d+$/.test(r))throw new Error("Invalid integer.");return e}function e(e){var t,i;var n;var s;var a;var o;var f,v,d;var l={};e=e.trimEnd().split("\n");n=e[1].trim().split(/\s+/);s=r(n[0]);a=r(n[1]);if(s<1||a<1||s+a!==e.length-2){throw new Error("Invalid vertex or triangle count.")}t=new Float32Array(s*3);i=new Uint32Array(a*3);for(f=0;f<s;f++){o=e[f+2].trim().split(/\s+/);for(v=0;v<3;v++){t[f*3+v]=Number(o[v]);if(!Number.isFinite(t[f*3+v])||!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(o[v])){throw new Error("Invalid vertex.")}}}for(f=0;f<a;f++){o=e[f+s+2].trim().split(/\s+/);for(v=0;v<3;v++){d=r(o[v]);if(d>=s){throw new Error("Invalid triangle index.")}i[f*3+v]=d}}l.type="polygon";l.vertices=t;l.shapes=[{indices:i}];return l}})();
