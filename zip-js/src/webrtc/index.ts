// Entry point of the WebRTC module bundle. The Rust module embeds this bundle
// and runs it once per page and frame realm.

import { installIce } from './ice';
import { installIdentity } from './identity';
import { installPeerConnection } from './peer';
import { installCertificate } from './certificate';
import { installSessionDescription } from './session';
import { installTransport } from './transport';

installIce();
installTransport();
installCertificate();
installSessionDescription();
installIdentity();
installPeerConnection();
