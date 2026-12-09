// Fixed vector for the restore envelope (specs/vault-restore.md R2), made with Node's crypto by
// scripts/vault-vectors/restore_vector.mjs, apart from restore.ts. The screen's code pins the same values for its side. Public test
// data: the keys are those of inboxVectors.ts, the words entries 3, 4 and 5 of testVectors.ts; none of it protects anything.
export const RESTORE_VECTOR = {
  "code": "K7QM2XWDH4RT",
  "requestId": "9c4e2a10-7b3d-4f6a-8e15-2d0b7a6c1f38",
  "userId": "6f1c2b4e-8d3a-4c5b-9e7f-0a1b2c3d4e5f",
  "kind": "dashcam_recovery",
  "carPkcs8": "MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgcXBnoHvJPyrJHv5D8zBCm8XKujfUgslXNoYpFb815tmhRANCAARBAKYYJDrvZ6YL0z/wWmfTtbwej6k3gVqH0T7Ke6/5BNZpfbARStZSMo+SGl0C2ADqhlqt8g7d60lcb5aHSijF",
  "carEpk": "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEQQCmGCQ672emC9M/8Fpn07W8Ho+pN4Fah9E+ynuv+QTWaX2wEUrWUjKPkhpdAtgA6oZarfIO3etJXG+Wh0ooxQ==",
  "browserPkcs8": "MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQg1q5G8SpQbfuh64iNQR7KcUhrZvXQexL7wVpBUgU1QqGhRANCAAQxYIGkP/Hc1pP61jGwM3n66XnsFEGfos19MR+L5Jyqj5tCiMZENriZMioX2Y8sg64n/URw0XEpT/VvXWFyqwJD",
  "browserEpk": "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEMWCBpD/x3NaT+tYxsDN5+ul57BRBn6LNfTEfi+Scqo+bQojGRDa4mTIqF9mPLIOuJ/1EcNFxKU/1b11hcqsCQw==",
  "words": [
    "rivup tebap zidob batug lemuk nomiz bukeg kutas genek sadif pefop gisiz kevon mugos zutof salu gakav galom bumu guler tidiz defu vamep rarab",
    "fisin musut gokud sepo gakav zavol zofab nupog tipo tisab vamep pofa fivub redub fazuv nokir bopaz moliz vizuv durip tepe vuvon pomab tileb",
    "resek gater telo nizif figap pumel nita larur vukuv zami goder zemab fenob retev marum lire mokut pokur gamad nenu takug bolaf zaniz ridev"
  ],
  "iv": "AQIDBAUGBwgJCgsM",
  "tag": "lcDiMFqojmSVq9TGsrP55PQ0W2Z/gWR9DH9nn5KEh0Q=",
  "shared": "49b8d172094cf033a01e3a5e477f6055315fd1f5eaf008a36b2fb589cb9ff306",
  "aesKey": "7944fefc8a25e6beb58d612d40b1e8e13a30f74ca850c69d20589d3c01e3d81b",
  "ciphertext": "vxnT14wxt+WF5vpfrOkNb6yP/r0rbRls38nNroFqHNeeR+aP0fz7bUwYN1PsyE0oniO1/b+ezwafth2noWqsBnk5i7Lp4aitzB9S4JwLFhsUtdXL4D0XbIEmPLgwBlwjZ9aeflqNZbtb6CTrvnMyDadkyF3jgIodx1ACDI/DJX+IzSMkkTO4hKgHd/vO92VAIkiL9Nmtn6ZkHVhkPP3ZJ/MgIMMOB2bD5lnDpnRAFCeEP3hB89YfK7qusgChAFzL5CXsHIOGj3fYz8aKyRrnUTUfE1atIrevnXyB77SMo/JWqWFzR3MoZGHLfv7U7tWGDf81X6/qQ3JAxw89nnfMw0aIltIXUemD1DH2gWLHUNY1s4uYygQaYygrTmh5al0Co1UPLQsY/N243IHF0C0OEvJtrXmjDdvsAZ/dGNg2NYMV8hbjmNq5kjAZOKWGn11QMbnMyceL6HnAsYEPnuzcgOnhVY1WVxkIlaKFE+R/pQTUuf4oG7qSEgNqPigYZtYoTlIQ87Did9YPlrr12w0S8nT2mzjvuWdTJZkCZM9491BVh8C/3YUgYAgX38v64N/1FR45egaDc6NjE5Ek5b4t66QYk1fXDMlpTNHwfPFM7tHK5tDp1K0oXqeTU98QCAmyu9kjPA/9hHQOarak+S1bztT+y5dAAJFqWOWX6VfSgIf5dnuSOzFU1m78iXYywkY4CJGd2bfS3iHAHxEiG9RhWMa3NmU7Bn+VLYTckzrwnrKWdu9v9YrCWlxZvcICX4RSm3y4UbitomPIrnLzMHGczxxqnmtAQIzeBcCUlx4ACGCiADk0AhbD/hLWKfbKblxS43FxuyMyIuXQFRM3IKH9JGfJaLJK1QLcRU6LM7NkU9gSQiNQs4JW3DfoLGDGKrlPU7Afh8LAUJmCzNAW+OLpsaSr0TaokMAOSRDzp3DYNNWhktyNLlebA10f915yJefqAHivTdsPfUVPglWYm2RDlAr4BAtmckb03cGK1PUkSja9E9rgip3LbzSy6AMR0DJL1jY/GM++aWv9AVhxWHLQ9wsp0KmDn3iBXeDsIMRcx8oRAc8UNBWnVInybXCXDdHpF/JZtUaOqz1TcWq/f072HXgSiVnLpxocJYMtuYsvOf/2Imiu1YssZm8pYCBJRfHdLyrSO/XGZSh1yydEbZf7PcaFkEIYpEQIsxzny+TMl+7hOwcr8SWaYyax3eHvayy2QaP1rsURLlLQDgOQv6ZinBkZTxSw0UIsBHJbhXpKsKb6x9FZczrqBjtGYSTOiyFo1G+h4D6FuRd+i3I+DM9e8aC+oINxRt2UYeE4fmb3q3A/gFMpLmUAfh1a+Ui1ZcD6lpzwqkdtl/CmkG3rPSb7Exiswee9M6uruEOEK/M+zCw="
} as const

