import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.util.*;

class SignUpdate {
    public static void main(String[] args)throws Exception{
        char[] password=new BufferedReader(new InputStreamReader(System.in)).readLine().toCharArray();
        KeyStore store=KeyStore.getInstance("PKCS12");
        try(InputStream in=Files.newInputStream(Path.of(args[0]))){store.load(in,password);}
        byte[] cert=store.getCertificate(args[1]).getEncoded();
        if(!HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(cert)).equals(args[2]))
            throw new SecurityException("Manifest signer must match APK");
        Signature signer=Signature.getInstance("SHA256withRSA");
        signer.initSign((PrivateKey)store.getKey(args[1],password));
        Arrays.fill(password,'\0');
        signer.update(("ProPulse-update-v1\nonline.propulsetechnologies.professionals\n"+args[3]+"\n"+args[4]+"\n"+args[5])
            .getBytes(java.nio.charset.StandardCharsets.UTF_8));
        System.out.println(Base64.getEncoder().encodeToString(signer.sign()));
    }
}
