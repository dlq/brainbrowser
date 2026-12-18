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
(function(){"use strict";self.addEventListener("message",function(r){var e;try{e=t(r.data.data)}catch(r){self.postMessage({error:true,error_message:"Invalid Wavefront OBJ mesh."});return}self.postMessage(e.result,e.transfer)});function r(r){var e=Math.fround(Number(r));if(!Number.isFinite(e)||!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(r)){throw new Error("Invalid coordinate.")}return e}function e(r,e){var n=Number(r);if(!Number.isSafeInteger(n)||!/^[+-]?\d+$/.test(r)||n===0||n<-e){throw new Error("Invalid OBJ index.")}return n<0?e+n:n-1}function n(r,e,n,t){var i=e[n]*3,s=e[n+1]*3,a=e[n+2]*3;var o=r[s]-r[i],u=r[a]-r[i];var c=r[s+1]-r[i+1],f=r[a+1]-r[i+1];var l=r[s+2]-r[i+2],d=r[a+2]-r[i+2];var h=c*d-l*f,v=l*u-o*d,m=o*f-c*u;var p=Math.hypot(h,v,m)||1;var g=t.length/3;t.push(Math.fround(h/p),Math.fround(v/p),Math.fround(m/p));return g}function t(t){var i;var s=[];var a=[];var o=0;var u=[];var c=[];var f;var l;var d;var h;var v,m,p,g;var w={};var _=[];w.shapes=[];function b(r){var n=r.split("/");if(n.length>3)throw new Error("Invalid face element.");i.indices.push(e(n[0],s.length/3));i.texture_indices.push(n[1]?e(n[1],o):null);i.normal_indices.push(n[2]?e(n[2],u.length/3):null)}t=t.split("\n");i={indices:[],texture_indices:[],normal_indices:[]};c.push(i);for(v=0,g=t.length;v<g;v++){l=t[v].split("#",1)[0].trim().split(/\s+/);d=l[0];h=l.length;switch(d){case"o":case"g":i={name:l[1],indices:[],texture_indices:[],normal_indices:[]};c.push(i);break;case"v":s.push(r(l[1]),r(l[2]),r(l[3]));break;case"vt":if(h<2)throw new Error("Missing texture coordinates.");o++;for(m=1;m<h;m++){a.push(r(l[m]))}break;case"vn":u.push(r(l[1]),r(l[2]),r(l[3]));break;case"f":if(h<4)throw new Error("Incomplete face.");for(p=2;p<h-1;p++){b(l[1]);b(l[p]);b(l[p+1])}break}}if(!s.length)throw new Error("Missing vertices.");w.type="polygon";w.vertices=new Float32Array(s);_.push(w.vertices.buffer);var x=u.length/3;if(c.some(function(r){return r.normal_indices.some(function(r){return r!==null})})){f=new Float32Array(s.length)}c.forEach(function(r){var e={};var t,i;if(r.indices.some(function(r){return r>=s.length/3})||r.normal_indices.some(function(r){return r!==null&&r>=x})||r.texture_indices.some(function(r){return r!==null&&r>=o})){throw new Error("OBJ index outside its attribute array.")}e.indices=new Uint32Array(r.indices);_.push(e.indices.buffer);if(f){var a=r.normal_indices;for(v=0,g=a.length;v<g;v++){if(a[v]===null){var c=v-v%3;var l=n(s,r.indices,c,u);for(var d=v;d<c+3;d++){if(a[d]===null)a[d]=l}}t=r.indices[v]*3;i=a[v]*3;f[t]=u[i];f[t+1]=u[i+1];f[t+2]=u[i+2]}}if(r.texture_indices.some(function(r){return r!==null})){e.texture_indices=new Uint32Array(r.texture_indices);_.push(e.texture_indices.buffer)}w.shapes.push(e)});if(f){c.forEach(function(r,e){var n=r.normal_indices.some(function(e,n){var t=r.indices[n]*3,i=e*3;return f[t]!==u[i]||f[t+1]!==u[i+1]||f[t+2]!==u[i+2]});if(!n)return;var t=new Float32Array(r.indices.length*3);r.normal_indices.forEach(function(r,e){for(var n=0;n<3;n++)t[3*e+n]=u[3*r+n]});w.shapes[e].cornerNormals=t;_.push(t.buffer)});w.normals=f;_.push(w.normals.buffer)}if(a.length>0){w.texture_coords=new Float32Array(a);_.push(w.texture_coords.buffer)}return{result:w,transfer:_}}})();
