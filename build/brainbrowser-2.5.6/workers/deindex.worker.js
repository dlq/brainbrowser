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
(function(){"use strict";self.addEventListener("message",function(e){var i=e.data;var r=i.shapes;var a=i.vertices;var f=i.normals;var o=i.colors;var m=[a.buffer];var x,u;var d,_;for(x=0,u=r.length;x<u;x++){d=r[x];_=n(d.indices,a,f,d.color||o);d.centroid=_.centroid;d.unindexed=_.unindexed;m.push(d.indices.buffer);m.push(d.unindexed.position.buffer);if(d.unindexed.normal){m.push(d.unindexed.normal.buffer)}if(d.unindexed.color){m.push(d.unindexed.color.buffer)}}if(f){m.push(f.buffer)}if(o){m.push(o.buffer)}i.deindexed=true;self.postMessage(i,m)});function n(n,i,r,a){n=n||[];i=i||[];r=r||[];a=a;var f=n.length;var o=f*3;var m=f*4;var x=r.length>0;var u,d,_,t,s;var v={};var l={};var c,y;var h,p;var z;if(a.length===4){s=true;u=a[0];d=a[1];_=a[2];t=a[3]}var b=new Float32Array(o);var g=x?new Float32Array(o):null;var w=new Float32Array(m);for(c=0,y=n.length;c<y;c++){e(v,i[n[c]*3],i[n[c]*3+1],i[n[c]*3+2])}l.x=v.min_x+(v.max_x-v.min_x)/2;l.y=v.min_y+(v.max_y-v.min_y)/2;l.z=v.min_z+(v.max_z-v.min_z)/2;for(c=0;c<f;c+=3){h=c*3;p=c*4;b[h]=i[n[c]*3];b[h+1]=i[n[c]*3+1];b[h+2]=i[n[c]*3+2];b[h+3]=i[n[c+1]*3];b[h+4]=i[n[c+1]*3+1];b[h+5]=i[n[c+1]*3+2];b[h+6]=i[n[c+2]*3];b[h+7]=i[n[c+2]*3+1];b[h+8]=i[n[c+2]*3+2];if(x){g[h]=r[n[c]*3];g[h+1]=r[n[c]*3+1];g[h+2]=r[n[c]*3+2];g[h+3]=r[n[c+1]*3];g[h+4]=r[n[c+1]*3+1];g[h+5]=r[n[c+1]*3+2];g[h+6]=r[n[c+2]*3];g[h+7]=r[n[c+2]*3+1];g[h+8]=r[n[c+2]*3+2]}if(s){w[p]=u;w[p+1]=d;w[p+2]=_;w[p+3]=t;w[p+4]=u;w[p+5]=d;w[p+6]=_;w[p+7]=t;w[p+8]=u;w[p+9]=d;w[p+10]=_;w[p+11]=t}else{w[p]=a[n[c]*4];w[p+1]=a[n[c]*4+1];w[p+2]=a[n[c]*4+2];w[p+3]=a[n[c]*4+3];w[p+4]=a[n[c+1]*4];w[p+5]=a[n[c+1]*4+1];w[p+6]=a[n[c+1]*4+2];w[p+7]=a[n[c+1]*4+3];w[p+8]=a[n[c+2]*4];w[p+9]=a[n[c+2]*4+1];w[p+10]=a[n[c+2]*4+2];w[p+11]=a[n[c+2]*4+3]}}z={centroid:l,bounding_box:v,unindexed:{position:b,normal:g,color:w}};return z}function e(n,e,i,r){if(!n.min_x||n.min_x>e){n.min_x=e}if(!n.max_x||n.max_x<e){n.max_x=e}if(!n.min_y||n.min_y>i){n.min_y=i}if(!n.max_y||n.max_y<i){n.max_y=i}if(!n.min_z||n.min_z>r){n.min_z=r}if(!n.max_z||n.max_z<r){n.max_z=r}}})();
