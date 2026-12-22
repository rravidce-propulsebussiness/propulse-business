package online.propulsetechnologies.professionals;
import java.security.*;
import java.util.*;
import java.nio.file.*;

public final class UpdateProofTest {
    public static void main(String[] args)throws Exception{
        PublicKey key=java.security.cert.CertificateFactory.getInstance("X.509")
            .generateCertificate(Files.newInputStream(Path.of(args[0]))).getPublicKey();
        String pkg="online.propulsetechnologies.professionals";
        byte[] signature=Base64.getDecoder().decode(args[2]);
        UpdateProof.verify(key,pkg,9,10,"7.0",args[1],signature);
        for(int i=0;i<5;i++){
            try{
                UpdateProof.verify(key,i==0?"other":pkg,i==1?10:9,i==2?11:10,i==3?"8.0":"7.0",
                    i==4?"0".repeat(64):args[1],signature);
                throw new AssertionError("Unexpected acceptance "+i);
            }catch(SecurityException expected){}
        }
        System.out.println("PASS signed update, wrong package, downgrade, substituted code, name and hash");
    }
}
