/** Each service's saved credentials (api_connections.config, decrypted) as
 *  its writer stores them. A config these refuse can't be used to connect. */
import { z } from "zod/v4";

const required = z.string().min(1);

const shapes = {
  tiingo: z.object({ apiKey: required }),
  sec: z.object({ contactEmail: required }),
  simplefin: z.object({ accessUrl: required }),
};

export type CredentialService = keyof typeof shapes;
export type CredentialConfig<S extends CredentialService> = z.output<
  (typeof shapes)[S]
>;

/** Typed per service, so a generic read keeps its service's config type. */
export const CREDENTIAL_SHAPES: {
  [S in CredentialService]: z.ZodType<CredentialConfig<S>>;
} = shapes;
