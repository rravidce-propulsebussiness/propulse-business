package online.propulsetechnologies.professionals;

import android.content.res.AssetManager;
import android.webkit.*;
import java.io.*;
import java.util.*;

// Virtualize the existing HTTPS origin. The API continues using HttpOnly cookies,
// same-origin CSRF checks and the production TLS stack.
final class LocalSite {
    private final AssetManager assets;
    LocalSite(AssetManager a){assets=a;}
    private static WebResourceResponse reject(){
        return new WebResourceResponse("text/plain","UTF-8",404,"Not found",
                Collections.emptyMap(),new ByteArrayInputStream(new byte[0]));
    }
    WebResourceResponse resolve(WebResourceRequest r){
        android.net.Uri u=r.getUrl();
        boolean main=r.isForMainFrame();
        String path=u.getPath();
        boolean trusted="https".equals(u.getScheme()) && "propulsetechnologies.online".equals(u.getHost())
                && u.getUserInfo()==null && (u.getPort()==443||u.getPort()==-1);
        if(!trusted)return main?reject():null;
        if(path==null||path.contains("..")||path.contains("\\")||path.indexOf(0)>=0)return reject();
        if(path.startsWith("/api/")||path.startsWith("/uploads/")||path.startsWith("/project-video-"))
            return main?reject():null;
        if(!"GET".equals(r.getMethod()))return reject();
        String file=main?"index.html":path.substring(1);
        if(!main&&(file.endsWith(".html")||file.startsWith("android-google/")))return reject();
        String mime=main?"text/html":file.endsWith(".js")?"application/javascript":
            file.endsWith(".css")?"text/css":file.endsWith(".svg")?"image/svg+xml":
            file.endsWith(".woff2")?"font/woff2":java.net.URLConnection.guessContentTypeFromName(file);
        if(mime==null)mime="application/octet-stream";
        try {
            Map<String,String> headers=new HashMap<>();
            headers.put("X-Content-Type-Options","nosniff");
            headers.put("Cache-Control","no-store");
            headers.put("Referrer-Policy","strict-origin-when-cross-origin");
            if(main)headers.put("Content-Security-Policy","script-src https://propulsetechnologies.online/assets/; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; worker-src 'none'");
            return new WebResourceResponse(mime,main||file.endsWith(".js")||file.endsWith(".css")?"utf-8":null,
                    200,"OK",headers,assets.open("web/"+file));
        } catch(IOException absent){return reject();}
    }
}
