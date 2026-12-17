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
(function(){"use strict";self.addEventListener("message",function(t){var e=a(t.data.data);self.postMessage(e,[e.values.buffer])});function a(a){var t;var e,r;var s,n,i,l;a=a.trim();e=a.split("\n");n=e.length;t=new Float32Array(n);r=parseFloat(e[0].trim().split(/\s+/)[4]);t[0]=r;i=r;l=r;for(s=1;s<n;s++){r=parseFloat(e[s].trim().split(/\s+/)[4]);t[s]=r;i=Math.min(i,r);l=Math.max(l,r)}return{values:new Float32Array(t),min:i,max:l}}})();
