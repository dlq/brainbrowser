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
(function(){"use strict";self.addEventListener("message",function(e){var r;try{r=n(e.data.data)}catch(e){self.postMessage({error:true,error_message:"Invalid Wavefront OBJ mesh."});return}self.postMessage(r.result,r.transfer)});function e(e){var r=Math.fround(Number(e));if(!Number.isFinite(r)||!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(e)){throw new Error("Invalid coordinate.")}return r}function r(e,r){var n=Number(e);if(!Number.isSafeInteger(n)||!/^[+-]?\d+$/.test(e)||n===0||n<-r){throw new Error("Invalid OBJ index.")}return n<0?r+n:n-1}function n(n){var i;var t=[];var s=[];var a=0;var o=[];var u=[];var c;var l;var f;var d;var h,v,m,p;var g={};var w=[];g.shapes=[];function _(e){var n=e.split("/");if(n.length>3)throw new Error("Invalid face element.");i.indices.push(r(n[0],t.length/3));i.texture_indices.push(n[1]?r(n[1],a):null);i.normal_indices.push(n[2]?r(n[2],o.length/3):null)}n=n.split("\n");i={indices:[],texture_indices:[],normal_indices:[]};u.push(i);for(h=0,p=n.length;h<p;h++){l=n[h].split("#",1)[0].trim().split(/\s+/);f=l[0];d=l.length;switch(f){case"o":case"g":i={name:l[1],indices:[],texture_indices:[],normal_indices:[]};u.push(i);break;case"v":t.push(e(l[1]),e(l[2]),e(l[3]));break;case"vt":if(d<2)throw new Error("Missing texture coordinates.");a++;for(v=1;v<d;v++){s.push(e(l[v]))}break;case"vn":o.push(e(l[1]),e(l[2]),e(l[3]));break;case"f":if(d<4)throw new Error("Incomplete face.");for(m=2;m<d-1;m++){_(l[1]);_(l[m]);_(l[m+1])}break}}if(!t.length)throw new Error("Missing vertices.");g.type="polygon";g.vertices=new Float32Array(t);w.push(g.vertices.buffer);if(o.length>0){c=new Float32Array(t.length)}u.forEach(function(e){var r={};var n,i;if(e.indices.some(function(e){return e>=t.length/3})||e.normal_indices.some(function(e){return e!==null&&e>=o.length/3})||e.texture_indices.some(function(e){return e!==null&&e>=a})){throw new Error("OBJ index outside its attribute array.")}r.indices=new Uint32Array(e.indices);w.push(r.indices.buffer);if(c){for(h=0,p=e.normal_indices.length;h<p;h++){if(e.normal_indices[h]===null)continue;n=e.indices[h]*3;i=e.normal_indices[h]*3;c[n]=o[i];c[n+1]=o[i+1];c[n+2]=o[i+2]}}if(e.texture_indices.some(function(e){return e!==null})){r.texture_indices=new Uint32Array(e.texture_indices);w.push(r.texture_indices.buffer)}g.shapes.push(r)});if(c){u.forEach(function(e,r){var n=e.normal_indices.some(function(r,n){if(r===null)return false;var i=e.indices[n]*3,t=r*3;return c[i]!==o[t]||c[i+1]!==o[t+1]||c[i+2]!==o[t+2]});if(!n)return;var i=new Float32Array(e.indices.length*3);e.normal_indices.forEach(function(r,n){var t=r===null?c:o;var s=(r===null?e.indices[n]:r)*3;for(var a=0;a<3;a++)i[3*n+a]=t[s+a]});g.shapes[r].cornerNormals=i;w.push(i.buffer)});g.normals=c;w.push(g.normals.buffer)}if(s.length>0){g.texture_coords=new Float32Array(s);w.push(g.texture_coords.buffer)}return{result:g,transfer:w}}})();
