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
(function(){"use strict";self.addEventListener("message",function(e){var r;try{r=n(e.data.data)}catch(e){self.postMessage({error:true,error_message:"Invalid Wavefront OBJ mesh."});return}self.postMessage(r.result,r.transfer)});function e(e){var r=Math.fround(Number(e));if(!Number.isFinite(r)||!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(e)){throw new Error("Invalid coordinate.")}return r}function r(e,r){var n=Number(e);if(!Number.isSafeInteger(n)||!/^[+-]?\d+$/.test(e)||n===0||n<-r){throw new Error("Invalid OBJ index.")}return n<0?r+n:n-1}function n(n){var t;var i=[];var s=[];var a=0;var u=[];var o=[];var c;var l;var f;var d;var h,v,p,m;var g={};var w=[];g.shapes=[];function _(e){var n=e.split("/");if(n.length>3)throw new Error("Invalid face element.");t.indices.push(r(n[0],i.length/3));t.texture_indices.push(n[1]?r(n[1],a):null);t.normal_indices.push(n[2]?r(n[2],u.length/3):null)}n=n.split("\n");t={indices:[],texture_indices:[],normal_indices:[]};o.push(t);for(h=0,m=n.length;h<m;h++){l=n[h].split("#",1)[0].trim().split(/\s+/);f=l[0];d=l.length;switch(f){case"o":case"g":t={name:l[1],indices:[],texture_indices:[],normal_indices:[]};o.push(t);break;case"v":i.push(e(l[1]),e(l[2]),e(l[3]));break;case"vt":if(d<2)throw new Error("Missing texture coordinates.");a++;for(v=1;v<d;v++){s.push(e(l[v]))}break;case"vn":u.push(e(l[1]),e(l[2]),e(l[3]));break;case"f":if(d<4)throw new Error("Incomplete face.");for(p=2;p<d-1;p++){_(l[1]);_(l[p]);_(l[p+1])}break}}if(!i.length)throw new Error("Missing vertices.");g.type="polygon";g.vertices=new Float32Array(i);w.push(g.vertices.buffer);if(u.length>0){c=new Float32Array(i.length)}o.forEach(function(e){var r={};var n,t;if(e.indices.some(function(e){return e>=i.length/3})||e.normal_indices.some(function(e){return e!==null&&e>=u.length/3})||e.texture_indices.some(function(e){return e!==null&&e>=a})){throw new Error("OBJ index outside its attribute array.")}r.indices=new Uint32Array(e.indices);w.push(r.indices.buffer);if(c){for(h=0,m=e.normal_indices.length;h<m;h++){if(e.normal_indices[h]===null)continue;n=e.indices[h]*3;t=e.normal_indices[h]*3;c[n]=u[t];c[n+1]=u[t+1];c[n+2]=u[t+2]}}if(e.texture_indices.some(function(e){return e!==null})){r.texture_indices=new Uint32Array(e.texture_indices);w.push(r.texture_indices.buffer)}g.shapes.push(r)});if(c){g.normals=c;w.push(g.normals.buffer)}if(s.length>0){g.texture_coords=new Float32Array(s);w.push(g.texture_coords.buffer)}return{result:g,transfer:w}}})();
