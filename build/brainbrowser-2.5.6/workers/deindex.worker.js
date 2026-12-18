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
(function(){"use strict";self.addEventListener("message",function(r){var n=r.data;var i=n.shapes;var t=n.vertices;var a=n.normals;var o=n.colors;var s=[t.buffer];var f,l;var u;for(f=0,l=i.length;f<l;f++){u=i[f];s.push(u.indices.buffer);if(!u.indices.length)continue;try{u.unindexed=e(n,u)}catch(e){self.postMessage({error:true,error_message:"Invalid indexed mesh."});return}s.push(u.unindexed.position.buffer,u.unindexed.color.buffer);if(u.unindexed.normal)s.push(u.unindexed.normal.buffer)}if(a){s.push(a.buffer)}if(o){s.push(o.buffer)}n.deindexed=true;self.postMessage(n,s)});function e(e,r){var n=r.indices;var i=e.vertices;var t=e.normals;var a=r.color||e.colors;var o=r.cornerNormals;var s=n.length;var f=i.length/3;var l=r.color&&a.length===s*4;var u=[Infinity,Infinity,Infinity];var h=[-Infinity,-Infinity,-Infinity];var v,d,c,g,m;if(!Number.isInteger(f)||s%(e.type==="line"?2:3)||t&&t.length&&t.length!==i.length||o&&(!ArrayBuffer.isView(o)||o.length!==s*3||!o.every(Number.isFinite))||!l&&a.length!==4&&a.length!==f*4){throw new Error("Invalid mesh attribute count.")}var y={position:new Float32Array(s*3),normal:o||(t&&t.length?new Float32Array(s*3):null),color:new Float32Array(s*4)};for(v=0;v<s;v++){c=n[v];if(!Number.isSafeInteger(c)||c<0||c>=f){throw new Error("Invalid mesh index.")}for(d=0;d<3;d++){m=i[c*3+d];u[d]=Math.min(u[d],m);h[d]=Math.max(h[d],m);y.position[v*3+d]=m;if(y.normal&&!o)y.normal[v*3+d]=t[c*3+d]}g=a.length===4?0:(l?v:c)*4;for(d=0;d<4;d++)y.color[v*4+d]=a[g+d]}r.centroid={x:(u[0]+h[0])/2,y:(u[1]+h[1])/2,z:(u[2]+h[2])/2};return y}})();
