package online.propulsetechnologies.professionals;

import java.nio.charset.StandardCharsets;
import java.security.PublicKey;
import java.security.Signature;

final class UpdateProof {
    static void verify(PublicKey key,String packageName,long installed,long target,String version,
                       String digest,byte[] signature)throws Exception{
        if(target<=installed||target>Integer.MAX_VALUE||!version.matches("[0-9.]{1,20}")||
           !digest.matches("[0-9a-f]{64}"))throw new SecurityException("Invalid update");
        Signature verifier=Signature.getInstance("SHA256withRSA");
        verifier.initVerify(key);
        verifier.update(("ProPulse-update-v1\n"+packageName+"\n"+target+"\n"+version+"\n"+digest)
                .getBytes(StandardCharsets.UTF_8));
        if(!verifier.verify(signature))throw new SecurityException("Untrusted update");
    }
}
