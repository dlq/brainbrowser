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
(function(){"use strict";self.addEventListener("message",function(r){var n=r.data;var i=n.shapes;var t=n.vertices;var a=n.normals;var o=n.colors;var s=[t.buffer];var f,l;var u;for(f=0,l=i.length;f<l;f++){u=i[f];s.push(u.indices.buffer);if(!u.indices.length)continue;try{u.unindexed=e(n,u)}catch(e){self.postMessage({error:true,error_message:"Invalid indexed mesh."});return}s.push(u.unindexed.position.buffer,u.unindexed.color.buffer);if(u.unindexed.normal)s.push(u.unindexed.normal.buffer)}if(a){s.push(a.buffer)}if(o){s.push(o.buffer)}n.deindexed=true;self.postMessage(n,s)});function e(e,r){var n=r.indices;var i=e.vertices;var t=e.normals;var a=r.color||e.colors;var o=n.length;var s=i.length/3;var f=r.color&&a.length===o*4;var l=[Infinity,Infinity,Infinity];var u=[-Infinity,-Infinity,-Infinity];var d,h,v,c,g;if(!Number.isInteger(s)||o%(e.type==="line"?2:3)||t&&t.length&&t.length!==i.length||!f&&a.length!==4&&a.length!==s*4){throw new Error("Invalid mesh attribute count.")}var m={position:new Float32Array(o*3),normal:t&&t.length?new Float32Array(o*3):null,color:new Float32Array(o*4)};for(d=0;d<o;d++){v=n[d];if(!Number.isSafeInteger(v)||v<0||v>=s){throw new Error("Invalid mesh index.")}for(h=0;h<3;h++){g=i[v*3+h];l[h]=Math.min(l[h],g);u[h]=Math.max(u[h],g);m.position[d*3+h]=g;if(m.normal)m.normal[d*3+h]=t[v*3+h]}c=a.length===4?0:(f?d:v)*4;for(h=0;h<4;h++)m.color[d*4+h]=a[c+h]}r.centroid={x:(l[0]+u[0])/2,y:(l[1]+u[1])/2,z:(l[2]+u[2])/2};return m}})();
