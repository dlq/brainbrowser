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
(function(){"use strict";self.addEventListener("message",function(s){var a=r(s.data.data);var e=[a.vertices.buffer,a.shapes[0].indices.buffer];self.postMessage(a,e)});function r(r){var s,a;var e;var t;var n;var i;var p,o;var v={};r=r.split("\n");e=r[1].trim().split(/\s+/);t=parseInt(e[0],10);n=parseInt(e[1],10);s=new Float32Array(t*3);a=new Uint32Array(n*3);for(p=0;p<t;p++){i=r[p+2].trim().split(/\s+/);o=p*3;s[o]=parseFloat(i[0]);s[o+1]=parseFloat(i[1]);s[o+2]=parseFloat(i[2])}for(p=0;p<n;p++){i=r[p+t+2].trim().split(/\s+/);o=p*3;a[o]=parseInt(i[0],10);a[o+1]=parseInt(i[1],10);a[o+2]=parseInt(i[2],10)}v.type="polygon";v.vertices=s;v.shapes=[{indices:a}];return v}})();
