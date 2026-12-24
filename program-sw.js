/* Staff alerts only. No page caching, so the portal always loads the latest version. */
self.addEventListener("push",function(e){var d={};try{d=e.data.json()}catch(x){}
  e.waitUntil(self.registration.showNotification(d.title||"Alpha staff portal",{body:d.body||"Something is waiting for you.",tag:d.tag||"alpha",renotify:true,icon:"alpha-icon-192.png",data:{hash:d.tag==="request"?"#requests":""}}))});
self.addEventListener("notificationclick",function(e){e.notification.close();var u=new URL("program.html"+((e.notification.data||{}).hash||""),self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({type:"window",includeUncontrolled:true}).then(function(l){var c=l.filter(function(x){return x.url.indexOf("/program.html")>0})[0];
    if(c)return c.navigate(u).then(function(w){return (w||c).focus()}).catch(function(){return self.clients.openWindow(u)});return self.clients.openWindow(u)}))});
