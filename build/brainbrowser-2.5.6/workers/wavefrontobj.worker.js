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
(function(){"use strict";self.addEventListener("message",function(s){var r=e(s.data.data);var a=r.result;var t=r.transfer;self.postMessage(a,t)});function e(e){var s;var r=[];var a=[];var t=[];var n=[];var i,p,u,c;var l;var o;var f;var h,d,v,_;var g,m;var F={};var b=[];F.shapes=[];e=e.split("\n");s={indices:[],texture_indices:[],normal_indices:[]};n.push(s);for(h=0,_=e.length;h<_;h++){l=e[h].replace(/^\s+/,"").replace(/\s+$/,"").split(/\s+/);o=l[0];f=l.length;if(!o.match("#")||l===""){switch(o){case"o":case"g":s={name:l[1],indices:[],texture_indices:[],normal_indices:[]};n.push(s);break;case"v":r.push(parseFloat(l[1]),parseFloat(l[2]),parseFloat(l[3]));break;case"vt":for(d=1;d<f;d++){a.push(parseFloat(l[d]))}break;case"vn":t.push(parseFloat(l[1]),parseFloat(l[2]),parseFloat(l[3]));break;case"f":p=s.indices;c=s.normal_indices;u=s.texture_indices;m=l[1].split("/");for(v=2;v<f-1;v++){p.push(parseInt(m[0],10)-1);u.push(parseInt(m[1],10)-1);if(m[2]){c.push(parseInt(m[2],10)-1)}g=l[v].split("/");p.push(parseInt(g[0],10)-1);u.push(parseInt(g[1],10)-1);if(g[2]){c.push(parseInt(g[2],10)-1)}g=l[v+1].split("/");p.push(parseInt(g[0],10)-1);u.push(parseInt(g[1],10)-1);if(g[2]){c.push(parseInt(g[2],10)-1)}}break}}}F.type="polygon";F.vertices=new Float32Array(r);b.push(F.vertices.buffer);if(t.length>0){i=new Float32Array(r.length)}n.forEach(function(e){var s={};var r,a;s.indices=new Uint32Array(e.indices);b.push(s.indices.buffer);if(e.normal_indices.length>0){for(h=0,_=e.normal_indices.length;h<_;h++){r=e.indices[h]*3;a=e.normal_indices[h]*3;i[r]=t[a];i[r+1]=t[a+1];i[r+2]=t[a+2]}}if(e.texture_indices.length>0){s.texture_indices=new Uint32Array(e.texture_indices);b.push(s.texture_indices.buffer)}F.shapes.push(s)});if(i){F.normals=new Float32Array(i);b.push(F.normals.buffer)}if(a.length>0){F.texture_coords=new Float32Array(a);b.push(F.texture_coords.buffer)}return{result:F,transfer:b}}})();
