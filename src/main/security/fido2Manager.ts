import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { BrowserWindow } from 'electron';
import type { FidoDeviceInfo } from '@shared/types';
import { parseAttestedAuthData, verifyWebAuthnAssertion } from './coseVerifier';

export const FIDO_RP_ID = 'scry.local';
export const FIDO_RP_NAME = 'SCRY';
export const FIDO_ORIGIN = 'https://scry.local';

// Known FIDO2/U2F USB Vendor IDs for friendly device naming
const KNOWN_FIDO_VENDORS: Record<string, string> = {
  '1EA8': 'Thetis FIDO2 Security Key',
  '1050': 'YubiKey Security Key',
  '096E': 'Feitian FIDO2 Security Key',
  '18D1': 'Google Titan Security Key',
  '20A0': 'Nitrokey Security Key',
  '0483': 'SoloKey FIDO2 Security Key',
  '1209': 'SoloKey / Open FIDO2 Key',
  '32A3': 'GoTrust Idem Key',
  '2CCF': 'HyperFIDO Security Key',
  '311F': 'TrustKey FIDO2 Security Key',
  '2581': 'FIDO2 Hardware Security Key',
  '0951': 'Kingston Security Key',
};

export interface FidoRegisterResult {
  credentialId: string; // base64url
  publicKeySpkiBase64: string;
  coseAlg: number;
  signCount: number;
  hmacSecretEnabled: boolean;
  hmacSecretFirst: Buffer | null; // 32-byte hardware secret if returned on MakeCredential (API v7+)
  prfSaltBase64: string;
}

export interface FidoAssertionResult {
  credentialId: string; // base64url
  signCount: number;
  hmacSecretFirst: Buffer | null; // 32-byte hardware secret if key supports CTAP2 hmac-secret/PRF
}

// Inline C# P/Invoke bridge against Windows 10/11 built-in webauthn.dll (verified against 10.0.26100.0 webauthn.h)
const WIN_WEBAUTHN_CSHARP = String.raw`
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class ScryWebAuthn {
    private const uint WEBAUTHN_AUTHENTICATOR_ATTACHMENT_CROSS_PLATFORM = 2;
    private const uint WEBAUTHN_USER_VERIFICATION_DISCOURAGED = 3;
    private const uint WEBAUTHN_ATTESTATION_CONVEYANCE_NONE = 1;
    private const uint WEBAUTHN_CTAP_TRANSPORT_USB = 1;
    private const uint WEBAUTHN_CTAP_TRANSPORT_NFC = 2;
    private const uint WEBAUTHN_CTAP_TRANSPORT_BLE = 4;

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WEBAUTHN_RP_ENTITY_INFORMATION {
        public uint dwVersion;
        public string pwszId;
        public string pwszName;
        public string pwszIcon;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WEBAUTHN_USER_ENTITY_INFORMATION {
        public uint dwVersion;
        public uint cbId;
        public IntPtr pbId;
        public string pwszName;
        public string pwszIcon;
        public string pwszDisplayName;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WEBAUTHN_CLIENT_DATA {
        public uint dwVersion;
        public uint cbClientDataJSON;
        public IntPtr pbClientDataJSON;
        public string pwszHashAlgId;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WEBAUTHN_COSE_CREDENTIAL_PARAMETER {
        public uint dwVersion;
        public string pwszCredentialType;
        public int lAlg;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct WEBAUTHN_COSE_CREDENTIAL_PARAMETERS {
        public uint cCredentialParameters;
        public IntPtr pCredentialParameters;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WEBAUTHN_CREDENTIAL {
        public uint dwVersion;
        public uint cbId;
        public IntPtr pbId;
        public string pwszCredentialType;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct WEBAUTHN_CREDENTIALS {
        public uint cCredentials;
        public IntPtr pCredentials;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WEBAUTHN_CREDENTIAL_EX {
        public uint dwVersion;
        public uint cbId;
        public IntPtr pbId;
        public string pwszCredentialType;
        public uint dwTransports;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct WEBAUTHN_CREDENTIAL_LIST {
        public uint cCredentials;
        public IntPtr ppCredentials;
    }

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WEBAUTHN_EXTENSION {
        public string pwszExtensionIdentifier;
        public uint cbExtension;
        public IntPtr pvExtension;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct WEBAUTHN_EXTENSIONS {
        public uint cExtensions;
        public IntPtr pExtensions;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct WEBAUTHN_HMAC_SECRET_SALT {
        public uint cbFirst;
        public IntPtr pbFirst;
        public uint cbSecond;
        public IntPtr pbSecond;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct WEBAUTHN_HMAC_SECRET_SALT_VALUES {
        public IntPtr pGlobalHmacSalt;
        public uint cCredWithHmacSecretSaltList;
        public IntPtr pCredWithHmacSecretSaltList;
    }

    // Version 6 (supports bEnablePrf + hmac-secret extension across Win10/Win11)
    [StructLayout(LayoutKind.Sequential)]
    private struct WEBAUTHN_AUTHENTICATOR_MAKE_CREDENTIAL_OPTIONS_V6 {
        public uint dwVersion;
        public uint dwTimeoutMilliseconds;
        public WEBAUTHN_CREDENTIALS CredentialList;
        public WEBAUTHN_EXTENSIONS Extensions;
        public uint dwAuthenticatorAttachment;
        [MarshalAs(UnmanagedType.Bool)] public bool bRequireResidentKey;
        public uint dwUserVerificationRequirement;
        public uint dwAttestationConveyancePreference;
        public uint dwFlags;
        public IntPtr pCancellationId;
        public IntPtr pExcludeCredentialList;
        public uint dwEnterpriseAttestation;
        public uint dwLargeBlobSupport;
        [MarshalAs(UnmanagedType.Bool)] public bool bPreferResidentKey;
        [MarshalAs(UnmanagedType.Bool)] public bool bBrowserInPrivateMode;
        [MarshalAs(UnmanagedType.Bool)] public bool bEnablePrf;
    }

    // Version 3 fallback for older Windows 10 builds (API version < 6)
    [StructLayout(LayoutKind.Sequential)]
    private struct WEBAUTHN_AUTHENTICATOR_MAKE_CREDENTIAL_OPTIONS_V3 {
        public uint dwVersion;
        public uint dwTimeoutMilliseconds;
        public WEBAUTHN_CREDENTIALS CredentialList;
        public WEBAUTHN_EXTENSIONS Extensions;
        public uint dwAuthenticatorAttachment;
        [MarshalAs(UnmanagedType.Bool)] public bool bRequireResidentKey;
        public uint dwUserVerificationRequirement;
        public uint dwAttestationConveyancePreference;
        public uint dwFlags;
        public IntPtr pCancellationId;
        public IntPtr pExcludeCredentialList;
    }

    // Version 6 GetAssertion options (supports pAllowCredentialList + pHmacSecretSaltValues)
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WEBAUTHN_AUTHENTICATOR_GET_ASSERTION_OPTIONS_V6 {
        public uint dwVersion;
        public uint dwTimeoutMilliseconds;
        public WEBAUTHN_CREDENTIALS CredentialList;
        public WEBAUTHN_EXTENSIONS Extensions;
        public uint dwAuthenticatorAttachment;
        public uint dwUserVerificationRequirement;
        public uint dwFlags;
        public string pwszU2fAppId;
        public IntPtr pbU2fAppId;
        public IntPtr pCancellationId;
        public IntPtr pAllowCredentialList;
        public uint dwCredLargeBlobOperation;
        public uint cbCredLargeBlob;
        public IntPtr pbCredLargeBlob;
        public IntPtr pHmacSecretSaltValues;
        [MarshalAs(UnmanagedType.Bool)] public bool bBrowserInPrivateMode;
    }

    // Output struct prefix matching webauthn.h versions 1..7
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    private struct WEBAUTHN_CREDENTIAL_ATTESTATION {
        public uint dwVersion;
        public string pwszFormatType;
        public uint cbAuthenticatorData;
        public IntPtr pbAuthenticatorData;
        public uint cbAttestation;
        public IntPtr pbAttestation;
        public uint dwAttestationDecodeType;
        public IntPtr pvAttestationDecode;
        public uint cbAttestationObject;
        public IntPtr pbAttestationObject;
        public uint cbCredentialId;
        public IntPtr pbCredentialId;
        // v2
        public WEBAUTHN_EXTENSIONS Extensions;
        // v3
        public uint dwUsedTransport;
        // v4
        [MarshalAs(UnmanagedType.Bool)] public bool bEpAtt;
        [MarshalAs(UnmanagedType.Bool)] public bool bLargeBlobSupported;
        [MarshalAs(UnmanagedType.Bool)] public bool bResidentKey;
        // v5
        [MarshalAs(UnmanagedType.Bool)] public bool bPrfEnabled;
        // v6
        public uint cbUnsignedExtensionOutputs;
        public IntPtr pbUnsignedExtensionOutputs;
        // v7
        public IntPtr pHmacSecret;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct WEBAUTHN_ASSERTION {
        public uint dwVersion;
        public uint cbAuthenticatorData;
        public IntPtr pbAuthenticatorData;
        public uint cbSignature;
        public IntPtr pbSignature;
        public WEBAUTHN_CREDENTIAL Credential;
        public uint cbUserId;
        public IntPtr pbUserId;
        // v2
        public WEBAUTHN_EXTENSIONS Extensions;
        public uint cbCredLargeBlob;
        public IntPtr pbCredLargeBlob;
        public uint dwCredLargeBlobStatus;
        // v3
        public IntPtr pHmacSecret;
    }

    [DllImport("webauthn.dll")]
    private static extern uint WebAuthNGetApiVersionNumber();

    [DllImport("webauthn.dll")]
    private static extern int WebAuthNAuthenticatorMakeCredential(
        IntPtr hWnd,
        ref WEBAUTHN_RP_ENTITY_INFORMATION pRpInformation,
        ref WEBAUTHN_USER_ENTITY_INFORMATION pUserInformation,
        ref WEBAUTHN_COSE_CREDENTIAL_PARAMETERS pPubKeyCredParams,
        ref WEBAUTHN_CLIENT_DATA pWebAuthNClientData,
        IntPtr pWebAuthNMakeCredentialOptions,
        out IntPtr ppWebAuthNCredentialAttestation);

    [DllImport("webauthn.dll", CharSet = CharSet.Unicode)]
    private static extern int WebAuthNAuthenticatorGetAssertion(
        IntPtr hWnd,
        string pwszRpId,
        ref WEBAUTHN_CLIENT_DATA pWebAuthNClientData,
        IntPtr pWebAuthNGetAssertionOptions,
        out IntPtr ppWebAuthNAssertion);

    [DllImport("webauthn.dll")]
    private static extern void WebAuthNFreeCredentialAttestation(IntPtr pAttestation);

    [DllImport("webauthn.dll")]
    private static extern void WebAuthNFreeAssertion(IntPtr pAssertion);

    [DllImport("webauthn.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr WebAuthNGetErrorName(int hr);

    [DllImport("user32.dll")]
    private static extern IntPtr GetForegroundWindow();

    private static string GetErrorNameSafe(int hr) {
        IntPtr ptr = WebAuthNGetErrorName(hr);
        return ptr != IntPtr.Zero ? Marshal.PtrToStringUni(ptr) : ("0x" + hr.ToString("X8"));
    }

    private static byte[] ReadBytes(IntPtr ptr, uint len) {
        if (ptr == IntPtr.Zero || len == 0) return new byte[0];
        byte[] dst = new byte[len];
        Marshal.Copy(ptr, dst, 0, (int)len);
        return dst;
    }

    public static Dictionary<string, object> Register(
        long hwndLong,
        string rpId,
        string rpName,
        string userIdBase64,
        string userName,
        string clientDataJsonUtf8Base64)
    {
        IntPtr hwnd = hwndLong != 0 ? new IntPtr(hwndLong) : GetForegroundWindow();
        uint apiVer = WebAuthNGetApiVersionNumber();

        byte[] userIdBytes = Convert.FromBase64String(userIdBase64);
        byte[] clientDataBytes = Convert.FromBase64String(clientDataJsonUtf8Base64);

        IntPtr pUserId = Marshal.AllocHGlobal(userIdBytes.Length);
        IntPtr pClientData = Marshal.AllocHGlobal(clientDataBytes.Length);
        IntPtr pAlgParams = IntPtr.Zero;
        IntPtr pHmacBool = IntPtr.Zero;
        IntPtr pExtArr = IntPtr.Zero;
        IntPtr pOpts = IntPtr.Zero;
        IntPtr pAttestation = IntPtr.Zero;

        try {
            Marshal.Copy(userIdBytes, 0, pUserId, userIdBytes.Length);
            Marshal.Copy(clientDataBytes, 0, pClientData, clientDataBytes.Length);

            var rp = new WEBAUTHN_RP_ENTITY_INFORMATION {
                dwVersion = 1,
                pwszId = rpId,
                pwszName = rpName,
                pwszIcon = null
            };

            var user = new WEBAUTHN_USER_ENTITY_INFORMATION {
                dwVersion = 1,
                cbId = (uint)userIdBytes.Length,
                pbId = pUserId,
                pwszName = userName,
                pwszIcon = null,
                pwszDisplayName = userName
            };

            var algs = new WEBAUTHN_COSE_CREDENTIAL_PARAMETER[] {
                new WEBAUTHN_COSE_CREDENTIAL_PARAMETER { dwVersion = 1, pwszCredentialType = "public-key", lAlg = -7 },
                new WEBAUTHN_COSE_CREDENTIAL_PARAMETER { dwVersion = 1, pwszCredentialType = "public-key", lAlg = -257 }
            };
            int paramSize = Marshal.SizeOf(typeof(WEBAUTHN_COSE_CREDENTIAL_PARAMETER));
            pAlgParams = Marshal.AllocHGlobal(paramSize * algs.Length);
            for (int i = 0; i < algs.Length; i++) {
                Marshal.StructureToPtr(algs[i], IntPtr.Add(pAlgParams, i * paramSize), false);
            }
            var pubKeyParams = new WEBAUTHN_COSE_CREDENTIAL_PARAMETERS {
                cCredentialParameters = (uint)algs.Length,
                pCredentialParameters = pAlgParams
            };

            var clientData = new WEBAUTHN_CLIENT_DATA {
                dwVersion = 1,
                cbClientDataJSON = (uint)clientDataBytes.Length,
                pbClientDataJSON = pClientData,
                pwszHashAlgId = "SHA-256"
            };

            // Request CTAP2 hmac-secret extension
            pHmacBool = Marshal.AllocHGlobal(4);
            Marshal.WriteInt32(pHmacBool, 1);
            var ext = new WEBAUTHN_EXTENSION {
                pwszExtensionIdentifier = "hmac-secret",
                cbExtension = 4,
                pvExtension = pHmacBool
            };
            pExtArr = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(WEBAUTHN_EXTENSION)));
            Marshal.StructureToPtr(ext, pExtArr, false);
            var extensions = new WEBAUTHN_EXTENSIONS { cExtensions = 1, pExtensions = pExtArr };

            if (apiVer >= 6) {
                var opts6 = new WEBAUTHN_AUTHENTICATOR_MAKE_CREDENTIAL_OPTIONS_V6 {
                    dwVersion = 6,
                    dwTimeoutMilliseconds = 60000,
                    CredentialList = new WEBAUTHN_CREDENTIALS(),
                    Extensions = extensions,
                    dwAuthenticatorAttachment = WEBAUTHN_AUTHENTICATOR_ATTACHMENT_CROSS_PLATFORM,
                    bRequireResidentKey = false,
                    dwUserVerificationRequirement = WEBAUTHN_USER_VERIFICATION_DISCOURAGED,
                    dwAttestationConveyancePreference = WEBAUTHN_ATTESTATION_CONVEYANCE_NONE,
                    dwFlags = 0,
                    pCancellationId = IntPtr.Zero,
                    pExcludeCredentialList = IntPtr.Zero,
                    dwEnterpriseAttestation = 0,
                    dwLargeBlobSupport = 0,
                    bPreferResidentKey = false,
                    bBrowserInPrivateMode = false,
                    bEnablePrf = true
                };
                pOpts = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(WEBAUTHN_AUTHENTICATOR_MAKE_CREDENTIAL_OPTIONS_V6)));
                Marshal.StructureToPtr(opts6, pOpts, false);
            } else {
                var opts3 = new WEBAUTHN_AUTHENTICATOR_MAKE_CREDENTIAL_OPTIONS_V3 {
                    dwVersion = 3,
                    dwTimeoutMilliseconds = 60000,
                    CredentialList = new WEBAUTHN_CREDENTIALS(),
                    Extensions = extensions,
                    dwAuthenticatorAttachment = WEBAUTHN_AUTHENTICATOR_ATTACHMENT_CROSS_PLATFORM,
                    bRequireResidentKey = false,
                    dwUserVerificationRequirement = WEBAUTHN_USER_VERIFICATION_DISCOURAGED,
                    dwAttestationConveyancePreference = WEBAUTHN_ATTESTATION_CONVEYANCE_NONE,
                    dwFlags = 0,
                    pCancellationId = IntPtr.Zero,
                    pExcludeCredentialList = IntPtr.Zero
                };
                pOpts = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(WEBAUTHN_AUTHENTICATOR_MAKE_CREDENTIAL_OPTIONS_V3)));
                Marshal.StructureToPtr(opts3, pOpts, false);
            }

            int hr = WebAuthNAuthenticatorMakeCredential(
                hwnd, ref rp, ref user, ref pubKeyParams, ref clientData, pOpts, out pAttestation);

            if (hr != 0 || pAttestation == IntPtr.Zero) {
                return new Dictionary<string, object> {
                    { "ok", false },
                    { "hr", hr },
                    { "errorName", GetErrorNameSafe(hr) }
                };
            }

            var att = (WEBAUTHN_CREDENTIAL_ATTESTATION)Marshal.PtrToStructure(
                pAttestation, typeof(WEBAUTHN_CREDENTIAL_ATTESTATION));

            byte[] credId = ReadBytes(att.pbCredentialId, att.cbCredentialId);
            byte[] authData = ReadBytes(att.pbAuthenticatorData, att.cbAuthenticatorData);

            bool hmacEnabled = (att.dwVersion >= 5 && att.bPrfEnabled);
            if (!hmacEnabled && att.dwVersion >= 2 && att.Extensions.cExtensions > 0 && att.Extensions.pExtensions != IntPtr.Zero) {
                int extSize = Marshal.SizeOf(typeof(WEBAUTHN_EXTENSION));
                for (uint i = 0; i < att.Extensions.cExtensions; i++) {
                    var outExt = (WEBAUTHN_EXTENSION)Marshal.PtrToStructure(
                        IntPtr.Add(att.Extensions.pExtensions, (int)(i * extSize)), typeof(WEBAUTHN_EXTENSION));
                    if (outExt.pwszExtensionIdentifier == "hmac-secret" && outExt.pvExtension != IntPtr.Zero && outExt.cbExtension >= 4) {
                        if (Marshal.ReadInt32(outExt.pvExtension) != 0) hmacEnabled = true;
                    }
                }
            }

            string hmacFirstB64 = null;
            if (att.dwVersion >= 7 && att.pHmacSecret != IntPtr.Zero) {
                var hs = (WEBAUTHN_HMAC_SECRET_SALT)Marshal.PtrToStructure(
                    att.pHmacSecret, typeof(WEBAUTHN_HMAC_SECRET_SALT));
                if (hs.cbFirst > 0 && hs.pbFirst != IntPtr.Zero) {
                    hmacFirstB64 = Convert.ToBase64String(ReadBytes(hs.pbFirst, hs.cbFirst));
                    hmacEnabled = true;
                }
            }

            return new Dictionary<string, object> {
                { "ok", true },
                { "credentialIdBase64", Convert.ToBase64String(credId) },
                { "authDataBase64", Convert.ToBase64String(authData) },
                { "hmacEnabled", hmacEnabled },
                { "hmacFirstBase64", hmacFirstB64 }
            };
        } finally {
            if (pAttestation != IntPtr.Zero) WebAuthNFreeCredentialAttestation(pAttestation);
            if (pOpts != IntPtr.Zero) Marshal.FreeHGlobal(pOpts);
            if (pExtArr != IntPtr.Zero) Marshal.FreeHGlobal(pExtArr);
            if (pHmacBool != IntPtr.Zero) Marshal.FreeHGlobal(pHmacBool);
            if (pAlgParams != IntPtr.Zero) Marshal.FreeHGlobal(pAlgParams);
            Marshal.FreeHGlobal(pClientData);
            Marshal.FreeHGlobal(pUserId);
        }
    }

    public static Dictionary<string, object> Assert(
        long hwndLong,
        string rpId,
        string clientDataJsonUtf8Base64,
        string[] allowCredIdsBase64,
        string prfSaltBase64)
    {
        IntPtr hwnd = hwndLong != 0 ? new IntPtr(hwndLong) : GetForegroundWindow();
        uint apiVer = WebAuthNGetApiVersionNumber();

        byte[] clientDataBytes = Convert.FromBase64String(clientDataJsonUtf8Base64);
        IntPtr pClientData = Marshal.AllocHGlobal(clientDataBytes.Length);
        var allocs = new List<IntPtr>();
        IntPtr pOpts = IntPtr.Zero;
        IntPtr pAssertion = IntPtr.Zero;

        try {
            Marshal.Copy(clientDataBytes, 0, pClientData, clientDataBytes.Length);
            var clientData = new WEBAUTHN_CLIENT_DATA {
                dwVersion = 1,
                cbClientDataJSON = (uint)clientDataBytes.Length,
                pbClientDataJSON = pClientData,
                pwszHashAlgId = "SHA-256"
            };

            IntPtr pAllowList = IntPtr.Zero;
            if (allowCredIdsBase64 != null && allowCredIdsBase64.Length > 0) {
                int ptrSize = IntPtr.Size;
                IntPtr ppCreds = Marshal.AllocHGlobal(ptrSize * allowCredIdsBase64.Length);
                allocs.Add(ppCreds);

                for (int i = 0; i < allowCredIdsBase64.Length; i++) {
                    byte[] cid = Convert.FromBase64String(allowCredIdsBase64[i]);
                    IntPtr pCid = Marshal.AllocHGlobal(cid.Length);
                    allocs.Add(pCid);
                    Marshal.Copy(cid, 0, pCid, cid.Length);

                    var credEx = new WEBAUTHN_CREDENTIAL_EX {
                        dwVersion = 1,
                        cbId = (uint)cid.Length,
                        pbId = pCid,
                        pwszCredentialType = "public-key",
                        dwTransports = WEBAUTHN_CTAP_TRANSPORT_USB | WEBAUTHN_CTAP_TRANSPORT_NFC | WEBAUTHN_CTAP_TRANSPORT_BLE
                    };
                    IntPtr pCredEx = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(WEBAUTHN_CREDENTIAL_EX)));
                    allocs.Add(pCredEx);
                    Marshal.StructureToPtr(credEx, pCredEx, false);
                    Marshal.WriteIntPtr(ppCreds, i * ptrSize, pCredEx);
                }

                var list = new WEBAUTHN_CREDENTIAL_LIST {
                    cCredentials = (uint)allowCredIdsBase64.Length,
                    ppCredentials = ppCreds
                };
                pAllowList = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(WEBAUTHN_CREDENTIAL_LIST)));
                allocs.Add(pAllowList);
                Marshal.StructureToPtr(list, pAllowList, false);
            }

            IntPtr pSaltValues = IntPtr.Zero;
            if (apiVer >= 6 && !string.IsNullOrEmpty(prfSaltBase64)) {
                byte[] saltBytes = Convert.FromBase64String(prfSaltBase64);
                IntPtr pSaltBytes = Marshal.AllocHGlobal(saltBytes.Length);
                allocs.Add(pSaltBytes);
                Marshal.Copy(saltBytes, 0, pSaltBytes, saltBytes.Length);

                var saltStruct = new WEBAUTHN_HMAC_SECRET_SALT {
                    cbFirst = (uint)saltBytes.Length,
                    pbFirst = pSaltBytes,
                    cbSecond = 0,
                    pbSecond = IntPtr.Zero
                };
                IntPtr pSaltStruct = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(WEBAUTHN_HMAC_SECRET_SALT)));
                allocs.Add(pSaltStruct);
                Marshal.StructureToPtr(saltStruct, pSaltStruct, false);

                var values = new WEBAUTHN_HMAC_SECRET_SALT_VALUES {
                    pGlobalHmacSalt = pSaltStruct,
                    cCredWithHmacSecretSaltList = 0,
                    pCredWithHmacSecretSaltList = IntPtr.Zero
                };
                pSaltValues = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(WEBAUTHN_HMAC_SECRET_SALT_VALUES)));
                allocs.Add(pSaltValues);
                Marshal.StructureToPtr(values, pSaltValues, false);
            }

            var opts6 = new WEBAUTHN_AUTHENTICATOR_GET_ASSERTION_OPTIONS_V6 {
                dwVersion = apiVer >= 6 ? 6u : 4u,
                dwTimeoutMilliseconds = 60000,
                CredentialList = new WEBAUTHN_CREDENTIALS(),
                Extensions = new WEBAUTHN_EXTENSIONS(),
                dwAuthenticatorAttachment = WEBAUTHN_AUTHENTICATOR_ATTACHMENT_CROSS_PLATFORM,
                dwUserVerificationRequirement = WEBAUTHN_USER_VERIFICATION_DISCOURAGED,
                dwFlags = 0,
                pwszU2fAppId = null,
                pbU2fAppId = IntPtr.Zero,
                pCancellationId = IntPtr.Zero,
                pAllowCredentialList = pAllowList,
                dwCredLargeBlobOperation = 0,
                cbCredLargeBlob = 0,
                pbCredLargeBlob = IntPtr.Zero,
                pHmacSecretSaltValues = pSaltValues,
                bBrowserInPrivateMode = false
            };

            pOpts = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(WEBAUTHN_AUTHENTICATOR_GET_ASSERTION_OPTIONS_V6)));
            Marshal.StructureToPtr(opts6, pOpts, false);

            int hr = WebAuthNAuthenticatorGetAssertion(hwnd, rpId, ref clientData, pOpts, out pAssertion);
            if (hr != 0 || pAssertion == IntPtr.Zero) {
                return new Dictionary<string, object> {
                    { "ok", false },
                    { "hr", hr },
                    { "errorName", GetErrorNameSafe(hr) }
                };
            }

            var assertion = (WEBAUTHN_ASSERTION)Marshal.PtrToStructure(
                pAssertion, typeof(WEBAUTHN_ASSERTION));

            byte[] authData = ReadBytes(assertion.pbAuthenticatorData, assertion.cbAuthenticatorData);
            byte[] sig = ReadBytes(assertion.pbSignature, assertion.cbSignature);
            byte[] credId = ReadBytes(assertion.Credential.pbId, assertion.Credential.cbId);

            string hmacFirstB64 = null;
            if (assertion.dwVersion >= 3 && assertion.pHmacSecret != IntPtr.Zero) {
                var hs = (WEBAUTHN_HMAC_SECRET_SALT)Marshal.PtrToStructure(
                    assertion.pHmacSecret, typeof(WEBAUTHN_HMAC_SECRET_SALT));
                if (hs.cbFirst > 0 && hs.pbFirst != IntPtr.Zero) {
                    hmacFirstB64 = Convert.ToBase64String(ReadBytes(hs.pbFirst, hs.cbFirst));
                }
            }

            return new Dictionary<string, object> {
                { "ok", true },
                { "credentialIdBase64", Convert.ToBase64String(credId) },
                { "authDataBase64", Convert.ToBase64String(authData) },
                { "signatureBase64", Convert.ToBase64String(sig) },
                { "hmacFirstBase64", hmacFirstB64 }
            };
        } finally {
            if (pAssertion != IntPtr.Zero) WebAuthNFreeAssertion(pAssertion);
            if (pOpts != IntPtr.Zero) Marshal.FreeHGlobal(pOpts);
            foreach (var ptr in allocs) Marshal.FreeHGlobal(ptr);
            Marshal.FreeHGlobal(pClientData);
        }
    }
}
`;

function getWindowHwndBigInt(win: BrowserWindow | null): string {
  if (!win || win.isDestroyed() || process.platform !== 'win32') return '0';
  try {
    const buf = win.getNativeWindowHandle();
    if (buf.length >= 8) return buf.readBigInt64LE(0).toString();
    if (buf.length >= 4) return buf.readInt32LE(0).toString();
  } catch {
    // Fallback to foreground window
  }
  return '0';
}

function runPowerShellJson<T>(script: string, timeoutMs = 75_000): Promise<T> {
  return new Promise((resolve, reject) => {
    const tmpFile = path.join(
      os.tmpdir(),
      `lg-webauthn-${process.pid}-${crypto.randomBytes(6).toString('hex')}.ps1`
    );
    try {
      fs.writeFileSync(tmpFile, script, { encoding: 'utf8', mode: 0o600 });
    } catch (err) {
      reject(err);
      return;
    }

    const cleanup = () => {
      try {
        if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
      } catch {
        // Ignore temp file cleanup race
      }
    };

    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', tmpFile],
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 2 * 1024 * 1024 },
      (err, stdout, stderr) => {
        cleanup();
        if (err) {
          reject(new Error(stderr?.trim() || err.message));
          return;
        }
        const lines = stdout
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean);
        const lastLine = lines[lines.length - 1];
        if (!lastLine) {
          reject(new Error('Empty response from Windows WebAuthn bridge.'));
          return;
        }
        try {
          resolve(JSON.parse(lastLine) as T);
        } catch {
          reject(new Error(`Invalid JSON from WebAuthn bridge: ${lastLine.slice(0, 200)}`));
        }
      }
    );
  });
}

function parsePnputilFidoDevices(stdout: string): FidoDeviceInfo[] {
  const blocks = stdout.split(/\r?\n\r?\n+/);
  const found: FidoDeviceInfo[] = [];
  const seenKeys = new Set<string>();

  for (const block of blocks) {
    const idMatch = block.match(/Instance ID:\s*(.+)/i);
    const descMatch = block.match(/Device Description:\s*(.+)/i);
    const mfgMatch = block.match(/Manufacturer Name:\s*(.+)/i);
    if (!idMatch) continue;

    const instanceId = idMatch[1].trim();
    const desc = descMatch?.[1].trim() ?? '';
    const mfg = mfgMatch?.[1].trim() ?? '';
    const upperId = instanceId.toUpperCase();

    const vidMatch = upperId.match(/VID_([0-9A-F]{4})/);
    const pidMatch = upperId.match(/PID_([0-9A-F]{4})/);
    const vid = vidMatch?.[1] ?? '';
    const pid = pidMatch?.[1] ?? '';

    const isFidoDesc = /\bfido\b|\bu2f\b|security key|thetis|yubikey|feitian|solokey|nitrokey/i.test(
      `${desc} ${mfg}`
    );
    const isKnownFidoHid = upperId.startsWith('HID\\') && vid in KNOWN_FIDO_VENDORS;

    if (!isFidoDesc && !isKnownFidoHid) continue;

    // Deduplicate multiple HID collections of the same physical security key by VID+PID
    const dedupeKey = vid && pid ? `${vid}:${pid}` : instanceId;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    const friendlyName =
      KNOWN_FIDO_VENDORS[vid] ||
      (desc && desc.toLowerCase() !== 'hid-compliant fido' ? desc : 'FIDO2 Hardware Security Key');

    found.push({
      instanceId,
      vendorId: vid || 'UNKNOWN',
      productId: pid || 'UNKNOWN',
      name: friendlyName,
      manufacturer: mfg || 'FIDO',
    });
  }

  return found;
}

export class Fido2Manager {
  isSupported(): boolean {
    return process.platform === 'win32';
  }

  async listConnectedFidoDevices(): Promise<FidoDeviceInfo[]> {
    if (process.platform !== 'win32') return [];
    return new Promise((resolve) => {
      execFile(
        'pnputil.exe',
        ['/enum-devices', '/connected', '/class', 'HIDClass'],
        { timeout: 3000, windowsHide: true, maxBuffer: 2 * 1024 * 1024 },
        (err, stdout) => {
          if (err || !stdout) {
            resolve([]);
            return;
          }
          resolve(parsePnputilFidoDevices(stdout));
        }
      );
    });
  }

  async registerSecurityKey(
    win: BrowserWindow | null,
    userLabel = 'SCRY Vault'
  ): Promise<FidoRegisterResult> {
    if (process.platform !== 'win32') {
      throw new Error('Native FIDO2 WebAuthn bridge is currently supported on Windows 10/11.');
    }

    const challenge = crypto.randomBytes(32);
    const userId = crypto.randomBytes(16);
    const prfSalt = crypto.randomBytes(32);

    const clientDataObj = {
      type: 'webauthn.create',
      challenge: challenge.toString('base64url'),
      origin: FIDO_ORIGIN,
      crossOrigin: false,
    };
    const clientDataB64 = Buffer.from(JSON.stringify(clientDataObj), 'utf8').toString('base64');
    const hwndStr = getWindowHwndBigInt(win);

    const psScript = `
$ErrorActionPreference = 'Stop'
$code = @'
${WIN_WEBAUTHN_CSHARP}
'@
Add-Type -TypeDefinition $code
$res = [ScryWebAuthn]::Register(
  [int64]${hwndStr},
  ${JSON.stringify(FIDO_RP_ID)},
  ${JSON.stringify(FIDO_RP_NAME)},
  ${JSON.stringify(userId.toString('base64'))},
  ${JSON.stringify(userLabel)},
  ${JSON.stringify(clientDataB64)}
)
ConvertTo-Json -InputObject $res -Compress
`;

    const raw = await runPowerShellJson<{
      ok: boolean;
      errorName?: string;
      hr?: number;
      credentialIdBase64?: string;
      authDataBase64?: string;
      hmacEnabled?: boolean;
      hmacFirstBase64?: string | null;
    }>(psScript);

    if (!raw.ok || !raw.credentialIdBase64 || !raw.authDataBase64) {
      throw new Error(this.formatWebAuthnError(raw.errorName, raw.hr));
    }

    const authData = Buffer.from(raw.authDataBase64, 'base64');
    const parsed = parseAttestedAuthData(authData);

    return {
      credentialId: parsed.credentialId.toString('base64url'),
      publicKeySpkiBase64: parsed.publicKeySpkiDer.toString('base64'),
      coseAlg: parsed.coseAlg,
      signCount: parsed.signCount,
      hmacSecretEnabled: Boolean(raw.hmacEnabled),
      hmacSecretFirst: raw.hmacFirstBase64 ? Buffer.from(raw.hmacFirstBase64, 'base64') : null,
      prfSaltBase64: prfSalt.toString('base64'),
    };
  }

  async authenticateSecurityKey(
    win: BrowserWindow | null,
    allowedCredentials: ReadonlyArray<{
      credentialId: string; // base64url
      publicKeySpkiBase64: string;
    }>,
    prfSaltBase64?: string
  ): Promise<FidoAssertionResult> {
    if (process.platform !== 'win32') {
      throw new Error('Native FIDO2 WebAuthn bridge is currently supported on Windows 10/11.');
    }
    if (allowedCredentials.length === 0) {
      throw new Error('No FIDO2 security keys are registered.');
    }

    const challenge = crypto.randomBytes(32);
    const clientDataObj = {
      type: 'webauthn.get',
      challenge: challenge.toString('base64url'),
      origin: FIDO_ORIGIN,
      crossOrigin: false,
    };
    const clientDataBytes = Buffer.from(JSON.stringify(clientDataObj), 'utf8');
    const hwndStr = getWindowHwndBigInt(win);

    const credIdsStdB64 = allowedCredentials.map((c) =>
      Buffer.from(c.credentialId, 'base64url').toString('base64')
    );
    const credArrayPs = `@(${credIdsStdB64.map((s) => JSON.stringify(s)).join(', ')})`;

    const psScript = `
$ErrorActionPreference = 'Stop'
$code = @'
${WIN_WEBAUTHN_CSHARP}
'@
Add-Type -TypeDefinition $code
[string[]]$ids = ${credArrayPs}
$res = [ScryWebAuthn]::Assert(
  [int64]${hwndStr},
  ${JSON.stringify(FIDO_RP_ID)},
  ${JSON.stringify(clientDataBytes.toString('base64'))},
  $ids,
  ${JSON.stringify(prfSaltBase64 ?? '')}
)
ConvertTo-Json -InputObject $res -Compress
`;

    const raw = await runPowerShellJson<{
      ok: boolean;
      errorName?: string;
      hr?: number;
      credentialIdBase64?: string;
      authDataBase64?: string;
      signatureBase64?: string;
      hmacFirstBase64?: string | null;
    }>(psScript);

    if (!raw.ok || !raw.credentialIdBase64 || !raw.authDataBase64 || !raw.signatureBase64) {
      throw new Error(this.formatWebAuthnError(raw.errorName, raw.hr));
    }

    const returnedCredId = Buffer.from(raw.credentialIdBase64, 'base64').toString('base64url');
    const matchedCred = allowedCredentials.find((c) => c.credentialId === returnedCredId);
    if (!matchedCred) {
      throw new Error('Security key returned an unregistered credential.');
    }

    const verifyRes = verifyWebAuthnAssertion({
      rpId: FIDO_RP_ID,
      expectedChallenge: challenge,
      clientDataJson: clientDataBytes,
      authenticatorData: Buffer.from(raw.authDataBase64, 'base64'),
      signature: Buffer.from(raw.signatureBase64, 'base64'),
      publicKeySpkiDer: Buffer.from(matchedCred.publicKeySpkiBase64, 'base64'),
    });

    if (!verifyRes.ok) {
      throw new Error(verifyRes.error);
    }

    return {
      credentialId: returnedCredId,
      signCount: verifyRes.signCount,
      hmacSecretFirst: raw.hmacFirstBase64 ? Buffer.from(raw.hmacFirstBase64, 'base64') : null,
    };
  }

  private formatWebAuthnError(errorName?: string, hr?: number): string {
    if (errorName === 'NotAllowedError') {
      return 'FIDO2 touch prompt was cancelled or timed out. Plug in your security key and touch its button when prompted.';
    }
    if (errorName === 'InvalidStateError') {
      return 'This security key is already registered.';
    }
    if (errorName === 'ConstraintError' || errorName === 'NotSupportedError') {
      return 'Security key rejected the requested options. Make sure your FIDO2 key is plugged in cleanly.';
    }
    return `FIDO2 security key error (${errorName ?? (hr !== undefined ? `0x${(hr >>> 0).toString(16)}` : 'unknown')}).`;
  }
}
