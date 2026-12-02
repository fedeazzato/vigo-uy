// Fixed vector for the confirmation of the inbox key (specs/vault-find-key.md R3), computed apart from carConfirm.ts with
// Node's crypto. The car's repository pins the same values for its side. Public test data: the code protects nothing, and the
// key is the one of inboxVectors.ts.
export const CAR_CONFIRM_VECTOR = {
  code: 'K7QM2XWDH4RT',
  requestId: '3f2a1b0c-9d8e-4f7a-b6c5-d4e3f2a1b0c9',
  userId: '6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f',
  keyId: '0b9d6a7e-1c2f-4e3d-8a5b-9c0d1e2f3a4b',
  publicKey:
    'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEQQCmGCQ672emC9M/8Fpn07W8Ho+pN4Fah9E+ynuv+QTWaX2wEUrWUjKPkhpdAtgA6oZarfIO3etJXG+Wh0ooxQ==',
  requestTag: 'JHz5zxKG/AwBWzm6kjI6ScMxencTuWfZ3GvFoUaY2Kc=',
  answerTag: 'pBGFhxbzB06B5VcEExXN69ocyigRzcu1ZfJtToztkdk=',
} as const
