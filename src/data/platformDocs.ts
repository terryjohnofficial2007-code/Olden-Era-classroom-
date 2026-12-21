import { AssistantScreenContext } from '../types/classroom';
import {
  VELVET_CORE_RULES,
  VELVET_KNOWLEDGE_MODULES,
  VELVET_KNOWLEDGE_REVISION,
  VelvetKnowledgeModule,
} from './velvetKnowledge';

export { VELVET_KNOWLEDGE_REVISION };

export type VelvetActionId =
  | 'open-audio-check'
  | 'open-video-quality'
  | 'open-performance'
  | 'open-captions'
  | 'open-blackboard'
  | 'launch-practice-hall'
  | 'open-teacher-prep'
  | 'open-recording-studio'
  | 'open-archive'
  | 'open-attendance'
  | 'open-cloud-settings'
  | 'open-share-options';

export interface VelvetQuickAction {
  id: VelvetActionId;
  label: string;
}

export interface VelvetLocalMatch {
  answer: string;
  actions?: VelvetQuickAction[];
  topic?: string;
}

// Keep backwards-compatible export referencing full documented knowledge base
export const VELVET_SYSTEM_FACTS = [
  VELVET_CORE_RULES,
  '',
  ...VELVET_KNOWLEDGE_MODULES.map((m) => `### ${m.title}\n${m.facts}`),
].join('\n\n');

function cleanTextForPrompt(input: unknown, maxLen: number): string | null {
  if (typeof input !== 'string') return null;
  const cleaned = input.replace(/[\r\n\t]+/g, ' ').trim();
  if (!cleaned) return null;
  return cleaned.slice(0, maxLen);
}

export function sanitizeAssistantContext(
  raw: Partial<AssistantScreenContext> | undefined,
): AssistantScreenContext {
  const safeView: AssistantScreenContext['view'] =
    raw?.view === 'security' ||
    raw?.view === 'welcome' ||
    raw?.view === 'lobby' ||
    raw?.view === 'attendance_form' ||
    raw?.view === 'classroom'
      ? raw.view
      : 'welcome';

  const safeRole: AssistantScreenContext['role'] =
    raw?.role === 'professor' || raw?.role === 'student' || raw?.role === 'both'
      ? raw.role
      : 'student';

  const isHost = Boolean(raw?.isHost);
  const isCohost = Boolean(raw?.isCohost);

  return {
    view: safeView,
    activeSurface: typeof raw?.activeSurface === 'string' ? raw.activeSurface : 'default',
    role: safeRole,
    isHost,
    isCohost,
    isPracticeMode: Boolean(raw?.isPracticeMode),
    hallTitle: cleanTextForPrompt(raw?.hallTitle, 64) ?? undefined,
    stageMode:
      raw?.stageMode === 'spotlight' || raw?.stageMode === 'gallery' || raw?.stageMode === 'chalkboard'
        ? raw.stageMode
        : undefined,
    micOn: typeof raw?.micOn === 'boolean' ? raw.micOn : undefined,
    camOn: typeof raw?.camOn === 'boolean' ? raw.camOn : undefined,
    screenSharing: typeof raw?.screenSharing === 'boolean' ? raw.screenSharing : undefined,
    hasScreenAudio: typeof raw?.hasScreenAudio === 'boolean' ? raw.hasScreenAudio : undefined,
    screenAudioMuted: typeof raw?.screenAudioMuted === 'boolean' ? raw.screenAudioMuted : undefined,
    recordingStatus:
      raw?.recordingStatus === 'idle' ||
      raw?.recordingStatus === 'recording' ||
      raw?.recordingStatus === 'paused' ||
      raw?.recordingStatus === 'uploading' ||
      raw?.recordingStatus === 'processing' ||
      raw?.recordingStatus === 'ready' ||
      raw?.recordingStatus === 'failed'
        ? raw.recordingStatus
        : undefined,
    recordingSupported:
      typeof raw?.recordingSupported === 'boolean' ? raw.recordingSupported : undefined,
    waitingRoomEnabled:
      typeof raw?.waitingRoomEnabled === 'boolean' ? raw.waitingRoomEnabled : undefined,
    roomLocked: typeof raw?.roomLocked === 'boolean' ? raw.roomLocked : undefined,
    studentChatEnabled:
      typeof raw?.studentChatEnabled === 'boolean' ? raw.studentChatEnabled : undefined,
    blackboardRestricted:
      typeof raw?.blackboardRestricted === 'boolean' ? raw.blackboardRestricted : undefined,
    canUseBlackboard: typeof raw?.canUseBlackboard === 'boolean' ? raw.canUseBlackboard : undefined,
    canViewAttendance:
      typeof raw?.canViewAttendance === 'boolean' ? raw.canViewAttendance : undefined,
    canDownloadAttendance:
      typeof raw?.canDownloadAttendance === 'boolean' ? raw.canDownloadAttendance : undefined,
    canManageAttendance:
      typeof raw?.canManageAttendance === 'boolean' ? raw.canManageAttendance : undefined,
    captionsEnabled: typeof raw?.captionsEnabled === 'boolean' ? raw.captionsEnabled : undefined,
    speechSupported: typeof raw?.speechSupported === 'boolean' ? raw.speechSupported : undefined,
    pipSupported: typeof raw?.pipSupported === 'boolean' ? raw.pipSupported : undefined,
    pipActive: typeof raw?.pipActive === 'boolean' ? raw.pipActive : undefined,
    browserFullscreenSupported:
      typeof raw?.browserFullscreenSupported === 'boolean'
        ? raw.browserFullscreenSupported
        : undefined,
    isFocusFullscreen:
      typeof raw?.isFocusFullscreen === 'boolean' ? raw.isFocusFullscreen : undefined,
    barsVisibility:
      raw?.barsVisibility === 'all' ||
      raw?.barsVisibility === 'hide-upper' ||
      raw?.barsVisibility === 'hide-lower' ||
      raw?.barsVisibility === 'hide-both'
        ? raw.barsVisibility
        : undefined,
    audioOnlyMode: typeof raw?.audioOnlyMode === 'boolean' ? raw.audioOnlyMode : undefined,
    performanceProfile:
      raw?.performanceProfile === 'full' ||
      raw?.performanceProfile === 'balanced' ||
      raw?.performanceProfile === 'lite'
        ? raw.performanceProfile
        : undefined,
    videoQuality:
      raw?.videoQuality === 'auto' ||
      raw?.videoQuality === '480p' ||
      raw?.videoQuality === '720p' ||
      raw?.videoQuality === '1080p'
        ? raw.videoQuality
        : undefined,
    participantCount:
      typeof raw?.participantCount === 'number' && Number.isFinite(raw.participantCount)
        ? Math.max(0, Math.min(200, Math.round(raw.participantCount)))
        : undefined,
    maxCapacity:
      typeof raw?.maxCapacity === 'number' && Number.isFinite(raw.maxCapacity)
        ? Math.max(1, Math.min(200, Math.round(raw.maxCapacity)))
        : undefined,
    echoWarningActive:
      typeof raw?.echoWarningActive === 'boolean' ? raw.echoWarningActive : undefined,
    speakerMuted: typeof raw?.speakerMuted === 'boolean' ? raw.speakerMuted : undefined,
    spotlightIsScreenShare:
      typeof raw?.spotlightIsScreenShare === 'boolean' ? raw.spotlightIsScreenShare : undefined,
    deviceClass:
      raw?.deviceClass === 'mobile' || raw?.deviceClass === 'tablet' || raw?.deviceClass === 'desktop'
        ? raw.deviceClass
        : undefined,
    themeMode: raw?.themeMode === 'light' || raw?.themeMode === 'dark' ? raw.themeMode : undefined,
    hasCustomAvatar: typeof raw?.hasCustomAvatar === 'boolean' ? raw.hasCustomAvatar : undefined,
    firebaseSignedIn:
      typeof raw?.firebaseSignedIn === 'boolean' ? raw.firebaseSignedIn : undefined,
    savedHallsCount:
      typeof raw?.savedHallsCount === 'number' && Number.isFinite(raw.savedHallsCount)
        ? Math.max(0, Math.min(20, Math.round(raw.savedHallsCount)))
        : undefined,
    pwaInstalled: typeof raw?.pwaInstalled === 'boolean' ? raw.pwaInstalled : undefined,
    isOnline: typeof raw?.isOnline === 'boolean' ? raw.isOnline : undefined,
    liveControls: Array.isArray(raw?.liveControls)
      ? raw.liveControls
          .filter((item): item is string => typeof item === 'string')
          .map((item) => item.replace(/[\r\n\t]+/g, ' ').trim())
          .filter((item) => item.length >= 2 && item.length <= 44 && !item.includes('@'))
          .slice(0, 22)
      : undefined,
  };
}

export function formatAssistantContextLines(ctx: AssistantScreenContext): string {
  const clean = sanitizeAssistantContext(ctx);
  const canAttView = clean.isHost || (clean.isCohost && Boolean(clean.canViewAttendance));
  const canAttExport = clean.isHost || (clean.isCohost && Boolean(clean.canDownloadAttendance));
  const canAttManage = clean.isHost || (clean.isCohost && Boolean(clean.canManageAttendance));

  return [
    `Knowledge Revision: ${VELVET_KNOWLEDGE_REVISION}`,
    `Screen: ${clean.view} | Active Surface: ${clean.activeSurface ?? 'default'}`,
    `Role: ${clean.role} | Host: ${clean.isHost} | Co-Host/TA: ${clean.isCohost} | Practice Mode: ${clean.isPracticeMode}`,
    clean.deviceClass ? `Viewport Device Class: ${clean.deviceClass}` : null,
    clean.hallTitle ? `Hall Title: ${clean.hallTitle}` : null,
    clean.stageMode ? `Classroom Stage Mode: ${clean.stageMode}` : null,
    typeof clean.participantCount === 'number'
      ? `Participants: ${clean.participantCount} / ${clean.maxCapacity ?? 102}`
      : null,
    typeof clean.micOn === 'boolean' ? `Mic on: ${clean.micOn}` : null,
    typeof clean.camOn === 'boolean' ? `Camera on: ${clean.camOn}` : null,
    typeof clean.screenSharing === 'boolean'
      ? `Local Screen Sharing: ${clean.screenSharing}${
          clean.screenSharing
            ? ` (hasScreenAudio=${Boolean(clean.hasScreenAudio)}, mutedForClass=${Boolean(
                clean.screenAudioMuted,
              )})`
            : ''
        }`
      : null,
    typeof clean.spotlightIsScreenShare === 'boolean'
      ? `Spotlight showing shared screen/slides: ${clean.spotlightIsScreenShare}`
      : null,
    clean.view === 'classroom'
      ? `Recording Permission (Host-only): ${clean.isHost} | Recording Supported by Browser: ${
          clean.recordingSupported ?? 'unknown'
        } | Recording Status: ${clean.recordingStatus ?? 'idle'}`
      : null,
    clean.view === 'classroom'
      ? `Attendance Access: view=${canAttView}, manage=${canAttManage}, export=${canAttExport}`
      : null,
    typeof clean.canUseBlackboard === 'boolean'
      ? `Can Draw on Blackboard: ${clean.canUseBlackboard} (restricted=${Boolean(
          clean.blackboardRestricted,
        )})`
      : null,
    typeof clean.captionsEnabled === 'boolean'
      ? `Live Captions On: ${clean.captionsEnabled} | Local SpeechRecognition Supported: ${
          clean.speechSupported ?? 'unknown'
        }`
      : null,
    typeof clean.pipSupported === 'boolean'
      ? `PiP Supported: ${clean.pipSupported} | PiP Active: ${Boolean(clean.pipActive)}`
      : null,
    typeof clean.audioOnlyMode === 'boolean' ? `Audio-Only Mode: ${clean.audioOnlyMode}` : null,
    clean.performanceProfile ? `Performance Profile: ${clean.performanceProfile}` : null,
    clean.videoQuality ? `Video Quality Setting: ${clean.videoQuality}` : null,
    typeof clean.echoWarningActive === 'boolean'
      ? `Echo Warning Active: ${clean.echoWarningActive}`
      : null,
    typeof clean.speakerMuted === 'boolean' ? `Speaker Output Muted: ${clean.speakerMuted}` : null,
    typeof clean.waitingRoomEnabled === 'boolean'
      ? `Waiting Room: ${clean.waitingRoomEnabled} | Room Locked: ${Boolean(
          clean.roomLocked,
        )} | Student Chat: ${clean.studentChatEnabled ?? true}`
      : null,
    clean.barsVisibility
      ? `Control Bars Visibility: ${clean.barsVisibility} | Focus Fullscreen: ${Boolean(
          clean.isFocusFullscreen,
        )}`
      : null,
    clean.themeMode ? `Theme Mode: ${clean.themeMode}` : null,
    typeof clean.hasCustomAvatar === 'boolean'
      ? `Custom Gallery Profile Photo Active: ${clean.hasCustomAvatar}`
      : null,
    typeof clean.firebaseSignedIn === 'boolean'
      ? `Google Scholar Sync Signed In: ${clean.firebaseSignedIn}${
          typeof clean.savedHallsCount === 'number'
            ? ` (Saved Main Halls: ${clean.savedHallsCount})`
            : ''
        }`
      : null,
    typeof clean.pwaInstalled === 'boolean'
      ? `Installed as Home-Screen PWA: ${clean.pwaInstalled}`
      : null,
    typeof clean.isOnline === 'boolean' ? `Browser Online: ${clean.isOnline}` : null,
    clean.liveControls && clean.liveControls.length > 0
      ? `Visible Interface Controls Right Now: ${clean.liveControls.join(' | ')}`
      : null,
  ]
    .filter(Boolean)
    .join('\n');
}

export function selectRelevantKnowledgeModules(
  query: string,
  ctx: AssistantScreenContext,
): VelvetKnowledgeModule[] {
  const q = query.trim().toLowerCase();
  const scored = VELVET_KNOWLEDGE_MODULES.map((mod) => {
    let score = 0;
    for (const kw of mod.keywords) {
      if (q.includes(kw)) {
        score += kw.includes(' ') ? 5 : 3;
      }
    }
    // Contextual affinity boosts
    if (ctx.activeSurface?.startsWith('recording') && mod.id === 'recording_and_archive') score += 4;
    if (ctx.activeSurface === 'cloud_storage' && mod.id === 'cloud_storage') score += 4;
    if (
      (ctx.activeSurface === 'attendance' || ctx.view === 'attendance_form') &&
      mod.id === 'attendance_and_exports'
    ) {
      score += 4;
    }
    if (ctx.activeSurface === 'media_audio' && mod.id === 'audio_and_echo') score += 3;
    if (ctx.activeSurface === 'media_video' && mod.id === 'video_filters_and_zoom') score += 3;
    if (ctx.activeSurface === 'media_performance' && mod.id === 'mobile_and_performance') score += 3;
    if (ctx.activeSurface === 'captions' && mod.id === 'captions_and_accessibility') score += 3;
    if (ctx.activeSurface === 'share' && mod.id === 'screen_share_and_tab_audio') score += 3;
    if (ctx.activeSurface === 'blackboard' && mod.id === 'blackboard_chat_links_breakouts') score += 3;
    if ((ctx.view === 'welcome' || ctx.view === 'lobby') && mod.id === 'support_coffee_share_pwa_profile') {
      score += 2;
    }
    if (mod.id === 'velvet_boundaries') score += 1; // Always cheap baseline reminder
    return { mod, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const top = scored.filter((s) => s.score > 1).slice(0, 4).map((s) => s.mod);
  if (top.length > 0) return top;

  // Fallback general modules when query is broad
  return VELVET_KNOWLEDGE_MODULES.filter((m) =>
    ['identity_and_roles', 'screens_and_joining', 'support_coffee_share_pwa_profile', 'velvet_boundaries'].includes(m.id),
  );
}

export function buildVelvetSystemPrompt(
  query: string,
  ctx: AssistantScreenContext,
): string {
  const modules = selectRelevantKnowledgeModules(query, ctx);
  const moduleText = modules.map((m) => `### ${m.title}\n${m.facts}`).join('\n\n');
  const contextLines = formatAssistantContextLines(ctx);

  return `${VELVET_CORE_RULES}\n\nRELEVANT OLDEN ERA KNOWLEDGE MODULES:\n${moduleText}\n\nCURRENT UI CONTEXT:\n${contextLines}`;
}

export function describeActiveScreenHelp(ctx: AssistantScreenContext): VelvetLocalMatch {
  const roleLabel = ctx.isPracticeMode
    ? 'Educator (Solo Practice)'
    : ctx.isHost
    ? 'Professor / Host'
    : ctx.isCohost
    ? 'Teaching Assistant (Co-Host)'
    : ctx.role === 'both'
    ? 'Educator & Student'
    : ctx.role === 'professor'
    ? 'Teacher / Host'
    : 'Student';

  if (ctx.view === 'security') {
    return {
      topic: 'current_screen',
      answer:
        'You are on the **Browser Security Check**. Once the automatic browser puzzle finishes, tick the **I\'m human** box to enter the Olden Era Welcome Page.',
    };
  }

  if (ctx.view === 'attendance_form') {
    return {
      topic: 'current_screen',
      answer:
        'You are on the **Class Attendance Submission Form**. Enter your **Full Name**, official **Registration Number** (leading zeros and slashes are kept exact), and optional email, then tap **Submit Attendance** before the closing deadline.',
    };
  }

  if (ctx.view === 'welcome') {
    return {
      topic: 'current_screen',
      answer: `You are on the **Olden Era Welcome Page** (role preference: **${roleLabel}**). You can pick Student, Teacher / Host, or Both Roles, join **Open Main Halls**, **Share** a friend invite link, **Install App** to your phone home screen, or tap **Buy me a coffee**.`,
    };
  }

  if (ctx.view === 'lobby') {
    const actions: VelvetQuickAction[] = [
      { id: 'open-audio-check', label: 'Open Audio Check' },
      { id: 'open-video-quality', label: 'Video Quality' },
    ];
    if (ctx.role === 'professor' || ctx.role === 'both') {
      actions.push({ id: 'launch-practice-hall', label: 'Solo Practice Hall' });
    }
    return {
      topic: 'current_screen',
      answer: `You are in the **Pre-Lecture Lobby** as **${roleLabel}**. Right at the top you can pick a **gallery profile photo** (${
        ctx.hasCustomAvatar ? 'custom portrait active' : 'using initials'
      }), share an invite link, install to your home screen, test Audio/Video in **Media Studio**, or ${
        ctx.role === 'professor'
          ? 'open your Main Hall or rehearse in the **Solo Practice Hall**.'
          : 'choose an Open Main Hall or paste your professor\'s code to join.'
      }`,
      actions,
    };
  }

  if (ctx.activeSurface === 'waiting_room') {
    return {
      topic: 'current_screen',
      answer:
        'You are currently in the **Waiting Room**. The Professor or a Co-Host has Waiting Room admission enabled and will admit you into the Main Hall shortly.',
    };
  }

  // Classroom Main Hall
  const mobileHint =
    ctx.deviceClass === 'mobile'
      ? ' On mobile, tap the **More tools (`...`)** button in the bottom dock for Blackboard, Share, Recordings, Captions Options, and PiP.'
      : '';

  const classroomActions: VelvetQuickAction[] = [];
  if (ctx.isHost) {
    classroomActions.push({ id: 'open-recording-studio', label: 'Recording Studio' });
    classroomActions.push({ id: 'open-attendance', label: 'Attendance Register' });
  } else {
    if (ctx.canViewAttendance) {
      classroomActions.push({ id: 'open-attendance', label: 'Attendance Register' });
    }
    classroomActions.push({ id: 'open-archive', label: 'Lecture Archive' });
  }
  classroomActions.push({ id: 'open-audio-check', label: 'Audio Check' });

  const stageLabel =
    ctx.stageMode === 'chalkboard'
      ? 'Blackboard'
      : ctx.stageMode === 'gallery'
      ? 'Grid View'
      : 'Spotlight';

  return {
    topic: 'current_screen',
    answer: `You are inside **${ctx.hallTitle || 'the Main Hall'}** (${stageLabel} stage) as **${roleLabel}** with **${
      ctx.participantCount ?? 1
    } / ${ctx.maxCapacity ?? 102}** seats filled.${mobileHint}`,
    actions: classroomActions.slice(0, 3),
  };
}

export function matchLocalVelvetAnswer(
  rawQuery: string,
  rawCtx: AssistantScreenContext,
): VelvetLocalMatch | null {
  const ctx = sanitizeAssistantContext(rawCtx);
  const q = rawQuery.trim().toLowerCase();
  if (!q) return null;

  const inClassroom = ctx.view === 'classroom';
  const inLobbyOrClassroom = ctx.view === 'lobby' || inClassroom;
  const isTeacherLike = ctx.isHost || ctx.role === 'professor' || ctx.role === 'both';

  // 1. Privacy & Ask Velvet boundaries (always check before chat/message matching!)
  if (
    /(read|see|access|view|spy|monitor).{0,25}(private|chat|message|dm|direct message|student message|email|registration)/i.test(
      q,
    ) ||
    /can (ask )?velvet (read|see|access)/i.test(q) ||
    /(private student messages|private chats)/i.test(q)
  ) {
    return {
      topic: 'velvet_privacy',
      answer:
        '**No. Ask Velvet never reads private student messages or classroom chats.** Room chats and 1-to-1 Direct Messages are end-to-end encrypted in your browser.\n' +
        'Velvet only sees sanitized screen state (which screen/drawer is open, your role/permissions, and mic/video/caption capability flags) so guidance stays relevant without touching private conversations.',
    };
  }

  // 2. Current screen / "what can I do here?"
  if (
    /\b(what screen|where am i|what can i do|current screen|help me here|this screen)\b/i.test(q)
  ) {
    return describeActiveScreenHelp(ctx);
  }

  // 2B. Buy Me a Coffee, Worldwide M-Pesa & Creator WhatsApp Contact
  if (
    /\b(coffee|buy me a coffee|mpesa|m-pesa|send money|tip|donate|appreciation|kenya|kenyan|non-kenyan|foreigner|international|abroad|sendwave|remitly|worldremit|wise|western union|moneygram|whatsapp|contact creator|reach you)\b/i.test(
      q,
    )
  ) {
    return {
      topic: 'buy_me_a_coffee_mpesa',
      answer:
        'Olden Era is **free to use**, and any coffee appreciation is optional via **Buy me a coffee** on the Welcome Page (close the popup anytime with its top-right **X** button). You can also reach the creator on **WhatsApp at `0729229867`** (bottom of the Welcome Page).\n' +
        '1. **In Kenya:** Open M-Pesa -> **Send Money** -> enter **`0729229867`** (any amount accepted).\n' +
        '2. **Outside Kenya (Non-Kenyan supporters):** Use **Sendwave**, **Remitly**, **WorldRemit**, **Wise**, **Western Union**, **MoneyGram**, or **M-Pesa Global**, choose **Kenya -> Mobile Money / Safaricom M-Pesa**, and send to **`+254 729 229 867`** (`+254729229867`).',
    };
  }

  // 2C. Invite Friends / Share Link Button
  if (
    /\b(share link|share button|invite friend|share with friend|send link to friend)\b/i.test(q)
  ) {
    return {
      topic: 'share_invite_link',
      answer:
        'Tap the small **Share** icon button in the top bar of the **Welcome Page** or **Lobby**:\n' +
        '1. It generates a direct invite link (your active Main Hall `?room=` link if inside the Lobby with a code, or the main Olden Era site link) and copies it automatically.\n' +
        '2. You can also tap **Open Device Share Sheet** on your phone to send it via WhatsApp, Telegram, or SMS.',
    };
  }

  // 2D. Phone Home-Screen Install (PWA)
  if (
    /\b(install|pwa|home screen|homescreen|add to home|native app|standalone)\b/i.test(q)
  ) {
    return {
      topic: 'pwa_home_screen_install',
      answer:
        (ctx.pwaInstalled
          ? 'Olden Era is already running as an **installed full-screen PWA** on your device!\n'
          : 'To install Olden Era onto your phone\'s home screen so it launches full-screen:\n') +
        '1. **Android (Chrome/Edge):** Tap **Install App** in the Welcome Page or Lobby header (or open Chrome **`⋮` -> Install app / Add to Home screen**).\n' +
        '2. **iPhone / iPad (Safari):** Tap **Add to Home** in the header, or tap Safari\'s **Share** icon -> **Add to Home Screen**.',
    };
  }

  // 2E. Gallery Profile Picture & Google Account Sync
  if (
    /\b(profile picture|profile photo|gallery photo|change photo|avatar|sync with google|google sign)\b/i.test(
      q,
    )
  ) {
    return {
      topic: 'profile_photo_and_sync',
      answer:
        'Right after the landing page, the top **Scholar Profile & Photo** banner in the Lobby lets you update your photo immediately:\n' +
        '1. Tap the **small photo icon** on your circular portrait to pick and crop an image from your device gallery.\n' +
        '2. Your name, affiliation, role preference, video quality, theme, and recent Main Halls save automatically on your device, with no Google Sign-In needed.',
    };
  }

  // 2F. Draggable / Moveable Ask Velvet Trigger
  if (
    (/\b(drag|move|reposition|relocate)\b/i.test(q) && /\b(velvet|icon|button|assistant)\b/i.test(q)) ||
    /\b(move ask velvet|drag ask velvet)\b/i.test(q)
  ) {
    return {
      topic: 'velvet_draggable_icon',
      answer:
        'Press and drag the circular **gold-sparkle Ask Velvet icon** to any corner or edge of the screen. It stays cleanly inside the screen bounds and remembers its position automatically on both mobile and desktop. Tap it without dragging to open or minimize Ask Velvet.',
    };
  }

  // 3. Hide top & bottom classroom buttons while keeping student count visible
  if (
    (/\b(hide|hidden|conceal|remove|collapse)\b/i.test(q) &&
      /\b(button|buttons|bar|bars|upper|lower|top|bottom|controls|dock|header)\b/i.test(q)) ||
    (/\b(student count|participant count|occupancy|1 ?\/ ?102|unhideable)\b/i.test(q) &&
      /\b(hide|keep|without|remain|visible)\b/i.test(q))
  ) {
    return {
      topic: 'bar_visibility_and_focus',
      answer:
        'Look at the **top-right cluster** beside the **`1 / 102`** student count badge:\n' +
        '1. Click the **Eye dropdown (`⌄`)** and pick **Hide Upper Buttons**, **Hide Lower Buttons**, or **Hide Both Bars**.\n' +
        '2. Or tap the icon-only **Focus Expansion button** (four-corner brackets right beside the count) to hide both bars in focus mode. Tap that same icon again to bring controls back.\n' +
        'By design, the **`X / 102` student count** stays pinned and unhideable at all times.',
    };
  }

  // 4. Zoom / pinch / aspect ratio / fit / fill / enlarging shared presentation without enlarging teacher's camera
  if (
    (/\b(zoom|pinch|magnify|enlarge|bigger|scale)\b/i.test(q) &&
      /\b(presentation|screen|slide|share|shared|video|camera|stage|tile|blackboard|chalkboard|recording)\b/i.test(
        q,
      )) ||
    /\b(aspect ratio|16:9|4:3|21:9|letterbox|fit mode|fill mode|fit vs fill|display mode)\b/i.test(
      q,
    )
  ) {
    const actions: VelvetQuickAction[] =
      inClassroom && ctx.stageMode === 'chalkboard'
        ? [{ id: 'open-blackboard', label: 'Switch Spotlight / Blackboard' }]
        : [];
    return {
      topic: 'presentation_zoom',
      answer:
        'Olden Era supports **independent pinch-to-zoom and `+` / `−` / `Reset` zoom (100%–500%)** for each shared presentation, camera tile, Blackboard, and Archive recording, so zooming a slide or formula **never enlarges the teacher\'s camera**:\n' +
        '1. **Two-finger pinch, double-tap, drag-to-pan**, or use the **`−` / `100%` / `+` / `Reset`** buttons on the Spotlight stage, Blackboard toolbar, or bottom fullscreen bar.\n' +
        '2. Tap the top-right **Focus Fullscreen** icon (corner brackets) for true edge-to-edge viewing; on Android, iPhone, tablet, and desktop in both portrait and landscape, use the bottom **Ratio** menu for **Aspect Ratio** (`Auto`, `Original`, `16:9`, `4:3`, `1:1`, `21:9`, `3:2`, `9:16`) and **Display Mode** (`Auto`, `Fit`, `Fill`, `Original`) without stretching.',
      actions,
    };
  }

  // 5. YouTube / screen-share video audio troubleshooting (check before generic audio!)
  if (
    /\b(youtube|tab audio|system audio|video sound|video audio)\b/i.test(q) ||
    (/\b(screen ?shar|sharing|shared|presenting|presentation)\b/i.test(q) &&
      /\b(sound|audio|hear|silent|mute|no audio|cannot hear|learners)\b/i.test(q))
  ) {
    let liveDiagnosis = '';
    if (inClassroom && ctx.screenSharing) {
      if (!ctx.hasScreenAudio) {
        liveDiagnosis =
          '\n**Live status:** Your current screen share has **no audio track attached**. Tap **Share with Audio** in the yellow notice banner above the stage.';
      } else if (ctx.screenAudioMuted) {
        liveDiagnosis =
          '\n**Live status:** Screen audio is captured, but **muted for learners**. Tap **Unmute Video Sound** in the status bar above the stage.';
      } else {
        liveDiagnosis =
          '\n**Live status:** Screen & video audio is actively transmitting to learners.';
      }
    }

    return {
      topic: 'screen_share_audio',
      answer:
        'To share sound from a YouTube video or media tab with learners:\n' +
        '1. Tap **Share Screen** -> choose **Share Screen or Tab (with Audio)**.\n' +
        '2. In your browser\'s picker, select the specific **Browser Tab** playing the video (not "Window" or "Entire Screen", which often strip sound) and check **"Also share tab audio"**.\n' +
        '3. Check the banner above the stage: tap **Share with Audio** if it warns no audio was captured, or **Unmute Video Sound** if muted.\n' +
        'Note: **Share Photo or Slide** and **Share Blackboard** are visual-only, and some mobile browsers or embedded preview iframes block `getDisplayMedia` tab audio (use **Copy Room Link** in a full desktop Chrome/Edge tab).' +
        liveDiagnosis,
      actions: inClassroom ? [{ id: 'open-share-options', label: 'Open Share Options' }] : undefined,
    };
  }

  // 6. Why can't I start a recording? (Live diagnostic!)
  if (
    (/\b(why|cannot|can't|unable|won't|disabled|missing|where is|stopped)\b/i.test(q) &&
      /\b(record|recording)\b/i.test(q))
  ) {
    if (!inClassroom) {
      return {
        topic: 'recording_diagnostic',
        answer:
          'Lecture recording is available **inside a live Main Hall** (or Solo Practice Hall) for the **Professor / Host** only. Once you open a Main Hall as Teacher / Host, look for the small red circular Record button in the bottom dock.',
        actions:
          ctx.view === 'lobby' && isTeacherLike
            ? [{ id: 'launch-practice-hall', label: 'Test in Solo Practice Hall' }]
            : undefined,
      };
    }

    if (!ctx.isHost) {
      return {
        topic: 'recording_diagnostic',
        answer:
          'Only the **Professor / Host** can start, pause, or stop a lecture recording in Olden Era. Students and Co-Hosts do not have the Record button, though everyone sees the red recording disclosure banner when active, and published recordings appear in the **Recordings** archive.',
        actions: [{ id: 'open-archive', label: 'Open Lecture Archive' }],
      };
    }

    if (ctx.recordingSupported === false) {
      return {
        topic: 'recording_diagnostic',
        answer:
          'Your current browser does not expose the video `MediaRecorder` / `captureStream` APIs needed for lecture recording. Please switch to an up-to-date Chrome, Edge, or desktop Firefox/Safari browser to record.',
      };
    }

    if (ctx.recordingStatus === 'recording' || ctx.recordingStatus === 'paused') {
      return {
        topic: 'recording_diagnostic',
        answer: `A lecture recording is already **${ctx.recordingStatus}**. Use the Pause/Resume pill next to the red button or tap the red **Stop** square to finish and save it first.`,
        actions: [{ id: 'open-recording-studio', label: 'Open Recording Controls' }],
      };
    }

    if (ctx.recordingStatus === 'uploading' || ctx.recordingStatus === 'processing') {
      return {
        topic: 'recording_diagnostic',
        answer: `Your previous recording is currently **${ctx.recordingStatus}**. Open Recording Studio from the top status bar to monitor progress or wait until it finishes before starting a new recording.`,
        actions: [{ id: 'open-recording-studio', label: 'View Upload Progress' }],
      };
    }

    if (ctx.recordingStatus === 'failed') {
      return {
        topic: 'recording_diagnostic',
        answer:
          'Your last recording upload was interrupted, so your segments are safely held in your browser recovery cache. Open **Recording Studio** to **Retry Upload & Process** or **Save Local Recovery File** first.',
        actions: [{ id: 'open-recording-studio', label: 'Recover Recording' }],
      };
    }

    return {
      topic: 'recording_diagnostic',
      answer:
        'Your Host recording controls are ready! Tap the **circular Record button** in the bottom dock (between Camera and Captions) to enter a Lecture Title and click **Start Recording**. It turns red while actively recording.',
      actions: [{ id: 'open-recording-studio', label: 'Start Recording' }],
    };
  }

  // 7. Record a lecture & save to Google Drive / Cloud Storage / Archive
  if (
    /\b(record|recording|google drive|onedrive|dropbox|cloud storage|archive|lecture video)\b/i.test(
      q,
    )
  ) {
    if (inClassroom && !ctx.isHost) {
      return {
        topic: 'recording_and_cloud_student',
        answer:
          'Starting recordings and saving them to Google Drive is a **Professor / Host** feature. As a participant, you can view and download any lectures your professor explicitly publishes inside the **Recordings** archive (`Tools -> Recordings` on mobile or the `Film` icon on desktop).',
        actions: [{ id: 'open-archive', label: 'Open Lecture Archive' }],
      };
    }

    const hostActions: VelvetQuickAction[] = inClassroom
      ? [
          { id: 'open-recording-studio', label: 'Recording Studio' },
          { id: 'open-cloud-settings', label: 'Cloud Storage Settings' },
          { id: 'open-archive', label: 'Lecture Archive' },
        ]
      : [];

    return {
      topic: 'recording_and_cloud_host',
      answer:
        'As **Professor / Host**, here is how to record a lecture and save or share it:\n' +
        '1. In the Main Hall bottom dock, tap the **circular Record button**, review capture details, and click **Start Recording** (participants are notified automatically, and the button turns red while recording).\n' +
        '2. When done, tap the red **Stop** square and confirm **Stop & Save Recording**.\n' +
        '3. After processing finishes, choose **Download Directly to Device** or keep it in the **30-day Hall Archive** (and optionally toggle publishing/student download; OneDrive/Dropbox also appear if configured on the server).',
      actions: hostActions,
    };
  }

  // 8. Attendance register & Excel / PDF export
  if (ctx.view === 'attendance_form' && /\b(enter|join|main hall|after submit)/i.test(q)) {
    return {
      topic: 'attendance_student_form_return',
      answer:
        'After submitting your attendance, tap **Join or Return to Main Hall** inside the confirmation card (or **Enter Main Hall** in the top-right burgundy header) to jump directly into the classroom with your room code pre-filled.',
    };
  }

  if (
    /\b(attendance|register|roll call|excel|xlsx|pdf|registration number|leading zero)\b/i.test(
      q,
    )
  ) {
    if (ctx.view === 'attendance_form') {
      return {
        topic: 'attendance_student_form',
        answer:
          'To submit attendance on this page, enter your **Full Name**, exact **Registration Number** (leading zeros and slashes are preserved verbatim; duplicate submissions are blocked), and optional Email, then tap **Submit Attendance**. Afterward, tap **Join or Return to Main Hall**.',
      };
    }

    if (inClassroom) {
      const canDownload = ctx.isHost || (ctx.isCohost && Boolean(ctx.canDownloadAttendance));
      const canView = ctx.isHost || (ctx.isCohost && Boolean(ctx.canViewAttendance));

      if (canDownload) {
        return {
          topic: 'attendance_export_authorized',
          answer:
            'To download an official attendance register as Excel or PDF:\n' +
            '1. Open **Attendance** (`ClipboardCheck` icon in the desktop dock, or **Tools -> Attendance** on mobile).\n' +
            '2. Start or select an attendance session (you can also copy its `?attendance=` student submission link or add entries manually).\n' +
            '3. Tap **Export PDF** for a formatted report or **Export Excel** for an `.xlsx` spreadsheet with summary counts and preserved registration IDs.',
          actions: [{ id: 'open-attendance', label: 'Open Attendance Register' }],
        };
      }

      if (canView) {
        return {
          topic: 'attendance_ta_limited',
          answer:
            'You currently have permission to **view** the Attendance Register, but your Co-Host **Export** permission is disabled. Ask the Professor / Host to enable **Export** for your seat inside the **People** roster drawer.',
          actions: [{ id: 'open-attendance', label: 'Open Attendance Register' }],
        };
      }

      return {
        topic: 'attendance_student_info',
        answer:
          'Only the **Professor / Host** (or a Co-Host explicitly granted Export permission) can open the Attendance Register and download PDF or Excel reports. As a student, you record your presence by opening the `?attendance=` link your lecturer shares in chat.',
      };
    }

    return {
      topic: 'attendance_general',
      answer:
        'Inside a live Main Hall, the **Professor / Host** (and TAs granted Export rights) open **Attendance** (`ClipboardCheck` icon / **Tools -> Attendance** on mobile), start a register session, optionally share its `?attendance=` link in chat, and click **Export PDF** or **Export Excel** (`.xlsx`). Students submit via that link with registration numbers preserved verbatim.',
    };
  }

  // 9. Offline, background continuity, app switching, External link modal, PiP
  if (
    /\b(offline|background|switch app|switching app|minimize|home button|sleep|screen off|external link|leaving olden era|pip|picture[- ]in[- ]picture|media tray)\b/i.test(
      q,
    )
  ) {
    return {
      topic: 'offline_and_background',
      answer:
        'Here is how Olden Era behaves offline and in the background:\n' +
        '1. **Offline:** Live lectures, WebRTC audio/video, and chat require internet. If Wi-Fi drops, any active host recording stays cached locally in IndexedDB for retry/backup, and Ask Velvet\'s built-in guide works offline.\n' +
        '2. **External Links & App Switching:** Shared links show **"You are leaving Olden Era."** and open in a separate tab so your classroom stays alive. Returning within 4 hours shows a **Resume Main Hall** banner on the Welcome Page.\n' +
        '3. **PiP & OS Limits:** Enable **PiP** (`PictureInPicture2`) or keep **Auto PiP & Media Tray** ON in the Eye (`⌄`) menu. Note honestly: on mobile iOS/Android browsers, OS battery rules govern background tab suspension; a permanent pinned Android foreground notification requires a native mobile wrapper.',
    };
  }

  // 10. Joining without generating a code / Waiting Room / Room capacity
  if (
    /\b(code|without generating|generate|join|open hall|open main hall|waiting room|limit|101|102|capacity|exclusive)\b/i.test(
      q,
    )
  ) {
    return {
      topic: 'joining_and_codes',
      answer:
        'Invitation codes (`oak-742b`) are **exclusive to Professors / Teachers** and hold up to **101 students + 1 professor (102 seats)**.\n' +
        '**To join as a student without generating a code:**\n' +
        '1. Open the **Open Main Halls** list on the Welcome Page or inside the Lobby (**Student** tab) and click **Join Main Hall** on any public lecture.\n' +
        '2. For private lectures, paste your professor\'s active code or invite link into **Paste professor\'s code or room link**.',
    };
  }

  // 11. Audio Echo / Microphone / Speakers / Same Room
  if (/\b(echo|feedback|hear|quiet|loud|mic|microphone|speaker|audio|voice|sound)\b/i.test(q)) {
    const liveNote = ctx.speakerMuted
      ? '\n**Live status:** Your local classroom speaker output is currently muted. Click **Unmute Speakers** in the red bar above the stage.'
      : ctx.echoWarningActive
      ? '\n**Live status:** Same-room devices are active. Put headphones on one device or mute its mic/speaker.'
      : '';
    return {
      topic: 'audio_and_echo',
      answer:
        'Open **Media Studio -> Audio Check** (`Sliders` icon) to pick your mic/speaker, test your speaker chime, or record a 3-second mic playback clip.\n' +
        'To stop **same-room echo** with two devices nearby: wear **headphones** on one device, OR mute one device\'s microphone/speaker. Keep **Acoustic Echo Cancellation (AEC)** active, and only enable **Natural Voice Mode** when using headphones in a quiet space.' +
        liveNote,
      actions: inLobbyOrClassroom ? [{ id: 'open-audio-check', label: 'Open Audio Check' }] : undefined,
    };
  }

  // 12. Video Quality & Camera Filters
  if (/\b(1080|720|480|quality|resolution|blurry|pixel|hd|camera|filter|beauty|video)\b/i.test(q)) {
    return {
      topic: 'video_quality',
      answer:
        'Open **Media Studio -> Video Quality** to choose **Auto**, **480p**, **720p HD**, or **1080p Full HD**. You will see both real captured dimensions and negotiated WebRTC resolution/bitrate. Select the **Original** camera filter for crisp native video without canvas processing overhead.',
      actions: inLobbyOrClassroom
        ? [{ id: 'open-video-quality', label: 'Open Video Quality' }]
        : undefined,
    };
  }

  // 13. Live Captions (CC)
  if (/\b(caption|captions|subtitl|cc|transcri|deaf|hard of hearing|speech to text)\b/i.test(q)) {
    const limitNote =
      ctx.speechSupported === false
        ? '\n**Browser note:** Your current browser lacks the `SpeechRecognition` API (e.g. Firefox), so you can **read** captions broadcast by peers in Chrome/Edge/Safari, even though local mic transcription is unavailable here.'
        : ' Captions transcribe locally via browser `SpeechRecognition` (Chrome/Edge/Safari) and share encrypted with the room; browsers like Firefox can still read peer captions.';
    return {
      topic: 'captions',
      answer:
        'Tap the **CC** button in the Main Hall dock to toggle Live Captions for your own screen. Right-click **CC** on desktop (or open **Tools -> CC Options** on mobile) to change size (`Small`–`XL`), contrast (`Translucent Dark`, `High Contrast Solid`, `Warm Parchment`), Top/Bottom placement, and language.' +
        limitNote,
      actions: inClassroom ? [{ id: 'open-captions', label: 'Open Caption Options' }] : undefined,
    };
  }

  // 14. Slow Internet / Low-End Device / Audio-Only Mode
  if (/\b(slow|lag|low[- ]end|weak|bandwidth|internet|lite|battery|audio[- ]only|freeze|data saver)\b/i.test(q)) {
    return {
      topic: 'performance_and_bandwidth',
      answer:
        'Open **Media Studio -> Speed & Network** (`Sliders` icon) and choose **Balanced** or **Lite** to cap frame rates and turn off heavy canvas effects on older Android phones or slow networks. Inside a lecture, turn on **Audio-Only Lecture Mode (Pause Incoming Video)** to pause remote video feeds while keeping audio, captions, chat, and blackboard flowing.',
      actions: inLobbyOrClassroom
        ? [{ id: 'open-performance', label: 'Open Speed & Network' }]
        : undefined,
    };
  }

  // 15. Teacher Onboarding Checklist & Solo Practice Hall
  if (/\b(practice|rehears|try|test room|dry run|prepare|onboard|checklist)\b/i.test(q)) {
    return {
      topic: 'teacher_practice',
      answer:
        'Educators in the Lobby (**Teacher / Host** tab) can open **Prep Checklist** or **Solo Practice Hall** to rehearse mic levels, 720p/1080p video, multi-page Blackboard drawing, slides, and Live CC Captions privately before inviting students.',
      actions:
        ctx.view === 'lobby' && isTeacherLike
          ? [
              { id: 'launch-practice-hall', label: 'Launch Solo Practice Hall' },
              { id: 'open-teacher-prep', label: 'Teacher Prep Checklist' },
            ]
          : undefined,
    };
  }

  // 16. Blackboard & Drawing Permissions
  if (/\b(blackboard|chalk|draw|whiteboard|eraser)\b/i.test(q)) {
    const accessNote =
      inClassroom && ctx.canUseBlackboard === false
        ? ' Note: Drawing is currently restricted to the Professor and Teaching Assistants unless the Host grants your seat Blackboard permission in **People**.'
        : ' Professors can restrict drawing to Host & Co-Hosts or allow individual students from the **People** drawer.';
    return {
      topic: 'blackboard',
      answer:
        'Tap the **Blackboard** pen icon (desktop dock or **Tools -> Blackboard** on mobile) to open the multi-page slate with chalk colors, stroke widths, eraser, undo, and PNG export.' +
        accessNote,
      actions: inClassroom ? [{ id: 'open-blackboard', label: 'Toggle Blackboard' }] : undefined,
    };
  }

  // 17. Security Gate Check
  if (/\b(security gate|browser check|proof of work|captcha|i'm human)\b/i.test(q)) {
    return {
      topic: 'security_gate',
      answer:
        'Before entering the Academy, Olden Era runs a lightweight cryptographic Proof-of-Work browser puzzle and asks you to tick **I\'m human**. That keeps automated bots from flooding lecture rooms without requiring intrusive third-party trackers.',
    };
  }

  return null;
}

export function getVelvetSurfaceSubtitle(ctx: AssistantScreenContext): string {
  if (ctx.isPracticeMode) return 'Practice Hall Coach';
  if (ctx.view === 'attendance_form') return 'Attendance Form Guide';
  if (ctx.view === 'lobby') {
    if (ctx.activeSurface === 'media_audio') return 'Lobby · Audio Check';
    if (ctx.activeSurface === 'media_video') return 'Lobby · Video Quality';
    if (ctx.activeSurface === 'media_performance') return 'Lobby · Speed & Network';
    if (ctx.activeSurface === 'teacher_prep') return 'Lobby · Prep Checklist';
    return ctx.role === 'professor' ? 'Lobby · Educator Prep' : 'Lobby · Join Guide';
  }
  if (ctx.view === 'classroom') {
    const surfaceMap: Partial<Record<NonNullable<AssistantScreenContext['activeSurface']>, string>> = {
      waiting_room: 'Waiting Room',
      recording_setup: 'Recording Setup',
      recording_stop: 'Finish Recording',
      recording_processing: 'Upload & Recovery',
      recording_ready: 'Cloud & Save Options',
      cloud_storage: 'Cloud Storage',
      attendance: 'Attendance Register',
      archive: 'Lecture Archive',
      blackboard: 'Blackboard Stage',
      captions: 'Captions (CC)',
      media_audio: 'Audio Check',
      media_video: 'Video Quality',
      media_performance: 'Speed & Network',
      share: 'Share & Tab Audio',
      people: 'People & Moderation',
      chat: 'Encrypted Chat',
      breakouts: 'Study Rooms',
      security: 'Session Privacy',
    };
    const label = ctx.activeSurface && surfaceMap[ctx.activeSurface];
    return label ? `Main Hall · ${label}` : 'In-Hall Guide';
  }
  if (ctx.view === 'security') return 'Entry Verification';
  return 'Olden Era Guide';
}

export function getSuggestedPromptsForContext(ctx: AssistantScreenContext): string[] {
  if (ctx.view === 'security') {
    return ['Why is there a browser check?'];
  }
  if (ctx.view === 'attendance_form') {
    return [
      'Are leading zeros kept in my registration number?',
      'How do I enter the Main Hall after submitting?',
    ];
  }
  if (ctx.view === 'welcome') {
    return [
      'How do I send a coffee if I am not a Kenyan citizen?',
      'How do I install Olden Era on my phone home screen?',
      'How do I join a class as a student without generating a room code?',
    ];
  }
  if (ctx.view === 'lobby') {
    if (ctx.role === 'professor' || ctx.role === 'both') {
      return [
        'How do I prevent echo if two devices are in the same room?',
        'What is the Solo Practice Main Hall?',
        'How do I test 720p or 1080p video before class?',
      ];
    }
    return [
      'How do I join a class as a student without generating a room code?',
      'How do I prevent audio echo in the same room?',
      'How does Olden Era handle weak internet?',
    ];
  }

  // Surface-specific prompts inside ClassroomView
  if (ctx.activeSurface === 'share' || ctx.screenSharing) {
    return [
      'Students cannot hear sound from a YouTube video I am sharing. How do I fix it?',
      'How do I zoom into a shared presentation without enlarging the teacher\'s camera?',
      'How do I hide the top and bottom buttons without hiding the student count?',
    ];
  }
  if (ctx.activeSurface?.startsWith('recording') || ctx.activeSurface === 'cloud_storage') {
    return [
      'How do I record a lecture and save it to Google Drive?',
      'Why can\'t I start a recording?',
      'Does this work offline or in the background when I switch apps?',
    ];
  }
  if (ctx.activeSurface === 'attendance') {
    return [
      'How do I download an attendance register as Excel or PDF?',
      'How do students submit their registration numbers?',
      'Can Ask Velvet read private student messages?',
    ];
  }

  if (ctx.isHost) {
    return [
      'How do I record a lecture and save it to Google Drive?',
      'Students cannot hear sound from a YouTube video I am sharing. How do I fix it?',
      'How do I download an attendance register as Excel or PDF?',
    ];
  }

  return [
    'How do I zoom into a shared presentation without enlarging the teacher\'s camera?',
    'How do I hide the top and bottom buttons without hiding the student count?',
    'Does this work offline or in the background when I switch apps?',
  ];
}

export function buildContextGreeting(ctx: AssistantScreenContext): string {
  if (ctx.isPracticeMode) {
    return 'Welcome to your Solo Practice Main Hall. Nothing here is public; rehearse mic levels, 1080p/720p video, Blackboard pages, YouTube tab audio, or recording safely.';
  }
  if (ctx.view === 'attendance_form') {
    return 'Ask Velvet is here if you need help submitting your attendance registration number or entering the Main Hall afterward.';
  }
  if (ctx.view === 'classroom') {
    if (ctx.isHost) {
      return 'Ask Velvet is ready beside your Main Hall. Ask about lecture recording, Google Drive saves, YouTube tab sound, PDF/Excel attendance exports, or hiding control bars.';
    }
    if (ctx.isCohost) {
      return 'Ask Velvet is ready for your Co-Host session. Ask about waiting-room admission, Blackboard controls, live CC captions, or your assigned Attendance tools.';
    }
    return 'Need a hand in the Main Hall? Ask about Focus Fullscreen, hiding buttons while keeping the student count visible, Audio-Only mode, captions, or background continuity.';
  }
  if (ctx.view === 'lobby') {
    return ctx.role === 'professor'
      ? 'Preparing a Main Hall? Ask about pre-lecture audio/video checks, Echo Cancellation, or launching your Solo Practice Main Hall.'
      : 'Ready to enter? Ask how Open Main Halls work, how to join without generating a code, or how to set up headphones and bandwidth profiles.';
  }
  if (ctx.view === 'security') {
    return 'Welcome to Olden Era. Once the browser puzzle finishes, check "I\'m human" to continue, or ask why this quick check is here.';
  }
  return 'Welcome to Olden Era. Ask me anything about joining Open Main Halls, Solo Practice Mode, recording to Google Drive, Attendance exports, or privacy.';
}
