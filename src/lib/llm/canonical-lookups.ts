/** Model calls one extract-places request may spend on canonical-name retries (R3 cost caps). Kept out of the route file: Next allows only its own exports there. */
export const MAX_CANONICAL_LOOKUPS_PER_REQUEST = 3;
