export const supportedLinkImportContentLocales = [
  "de",
  "en",
  "es",
  "fr",
  "ja",
  "ko",
  "pt-BR",
  "pt-PT",
  "zh-Hans",
  "zh-Hant"
] as const;

export type LinkImportContentLocale = typeof supportedLinkImportContentLocales[number];

export type LinkImportContentStrings = {
  descriptionHeading: string;
  authorHeading: string;
  hookHeading: string;
  transcriptHeading: string;
  unavailable: string;
  unknownAuthor: string;
  noSpeechSavedNote: string;
  noSpeechNoCaptionNote: string;
  photoNoTextNote: string;
  photoNoTextNoCaptionNote: string;
  loginRequiredNote: string;
  liveStreamUnavailableNote: string;
  rateLimitedNote: string;
  mediaTooLargeNote: string;
  podcastExclusiveUnavailableNote: string;
};

const stringsByLocale: Record<LinkImportContentLocale, LinkImportContentStrings> = {
  de: {
    descriptionHeading: "Beschreibung",
    authorHeading: "Autor",
    hookHeading: "Aufhänger",
    transcriptHeading: "Transkript",
    unavailable: "Nicht verfügbar",
    unknownAuthor: "Unbekannter Autor",
    noSpeechSavedNote: "In diesem Video wurden weder Sprache noch Bildschirmtext erkannt. Die Beitragsbeschreibung und der Originallink wurden gespeichert.",
    noSpeechNoCaptionNote: "In diesem Video wurden weder Sprache noch Bildschirmtext erkannt. Der Originallink wurde gespeichert.",
    photoNoTextNote: "In den Bildern wurde kein lesbarer Text erkannt. Die Beitragsbeschreibung und der Originallink wurden gespeichert.",
    photoNoTextNoCaptionNote: "In den Bildern wurde kein lesbarer Text erkannt. Der Originallink wurde gespeichert.",
    loginRequiredNote: "Dieser Beitrag ist privat oder eingeschränkt und kann nicht öffentlich ausgelesen werden. Der Originallink wurde gespeichert.",
    liveStreamUnavailableNote: "Dieser Livestream läuft noch. Versuche es erneut, sobald er beendet ist.",
    rateLimitedNote: "Die Quellplattform schränkt den Zugriff vorübergehend ein. Bitte versuche es später erneut.",
    mediaTooLargeNote: "Dieses Video überschreitet das Größenlimit für den Import. Der Originallink wurde gespeichert.",
    podcastExclusiveUnavailableNote: "Diese Podcast-Folge ist plattformexklusiv und nicht über einen öffentlichen Audio-Feed verfügbar. Der Originallink wurde gespeichert."
  },
  en: {
    descriptionHeading: "Description",
    authorHeading: "Author",
    hookHeading: "Hook",
    transcriptHeading: "Transcript",
    unavailable: "Unavailable",
    unknownAuthor: "Unknown author",
    noSpeechSavedNote: "No spoken dialogue or on-screen text was detected in this video. The post caption and source link have been saved.",
    noSpeechNoCaptionNote: "No spoken dialogue or on-screen text was detected in this video. The source link has been saved.",
    photoNoTextNote: "No readable text was detected in the images. The post caption and source link have been saved.",
    photoNoTextNoCaptionNote: "No readable text was detected in the images. The source link have been saved.",
    loginRequiredNote: "This post is private or restricted and cannot be accessed publicly. The source link has been saved.",
    liveStreamUnavailableNote: "This livestream is still in progress. Try importing again after it ends.",
    rateLimitedNote: "The source platform is temporarily limiting access. Please try again later.",
    mediaTooLargeNote: "This video exceeds the import size limit. The source link has been saved.",
    podcastExclusiveUnavailableNote: "This episode isn’t publicly available via an open podcast feed, so ChillScript can’t transcribe it. Public podcasts work normally."
  },
  es: {
    descriptionHeading: "Descripción",
    authorHeading: "Autor",
    hookHeading: "Gancho",
    transcriptHeading: "Transcripción",
    unavailable: "No disponible",
    unknownAuthor: "Autor desconocido",
    noSpeechSavedNote: "No se detectó voz ni texto en pantalla en este video. Se guardaron la descripción de la publicación y el enlace original.",
    noSpeechNoCaptionNote: "No se detectó voz ni texto en pantalla en este video. Se guardó el enlace original.",
    photoNoTextNote: "No se detectó texto legible en las imágenes. Se guardaron la descripción de la publicación y el enlace original.",
    photoNoTextNoCaptionNote: "No se detectó texto legible en las imágenes. Se guardó el enlace original.",
    loginRequiredNote: "Esta publicación es privada o restringida y no se puede leer públicamente. Se guardó el enlace original.",
    liveStreamUnavailableNote: "Esta transmisión en vivo aún está en curso. Inténtalo de nuevo cuando termine.",
    rateLimitedNote: "La plataforma de origen está limitando temporalmente el acceso. Inténtalo más tarde.",
    mediaTooLargeNote: "Este video supera el límite de tamaño para importar. Se guardó el enlace original.",
    podcastExclusiveUnavailableNote: "Este episodio es exclusivo de su plataforma y no está disponible en un feed público de podcast. Se guardó el enlace original."
  },
  fr: {
    descriptionHeading: "Description",
    authorHeading: "Auteur",
    hookHeading: "Accroche",
    transcriptHeading: "Transcription",
    unavailable: "Indisponible",
    unknownAuthor: "Auteur inconnu",
    noSpeechSavedNote: "Aucune voix ni texte à l’écran n’a été détecté dans cette vidéo. La légende et le lien source ont été enregistrés.",
    noSpeechNoCaptionNote: "Aucune voix ni texte à l’écran n’a été détecté dans cette vidéo. Le lien source a été enregistré.",
    photoNoTextNote: "Aucun texte lisible n’a été détecté dans les images. La légende et le lien source ont été enregistrés.",
    photoNoTextNoCaptionNote: "Aucun texte lisible n’a été détecté dans les images. Le lien source a été enregistré.",
    loginRequiredNote: "Cette publication est privée ou restreinte et ne peut pas être lue publiquement. Le lien source a été enregistré.",
    liveStreamUnavailableNote: "Ce direct est toujours en cours. Réessayez une fois qu’il sera terminé.",
    rateLimitedNote: "La plateforme source limite temporairement l’accès. Veuillez réessayer plus tard.",
    mediaTooLargeNote: "Cette vidéo dépasse la limite de taille d’importation. Le lien source a été enregistré.",
    podcastExclusiveUnavailableNote: "Cet épisode est exclusif à sa plateforme et n’est pas accessible via un flux podcast public. Le lien source a été enregistré."
  },
  ja: {
    descriptionHeading: "説明",
    authorHeading: "作者",
    hookHeading: "フック",
    transcriptHeading: "文字起こし",
    unavailable: "取得できません",
    unknownAuthor: "不明な作者",
    noSpeechSavedNote: "この動画には音声や画面内テキストが検出されませんでした。投稿の説明文と元のリンクを保存しました。",
    noSpeechNoCaptionNote: "この動画には音声や画面内テキストが検出されませんでした。元のリンクを保存しました。",
    photoNoTextNote: "画像内に読み取れるテキストは見つかりませんでした。投稿の説明文と元のリンクを保存しました。",
    photoNoTextNoCaptionNote: "画像内に読み取れるテキストは見つかりませんでした。元のリンクを保存しました。",
    loginRequiredNote: "この投稿は非公開または制限されているため取得できません。元のリンクを保存しました。",
    liveStreamUnavailableNote: "このライブ配信はまだ進行中です。終了後に再度お試しください。",
    rateLimitedNote: "元のプラットフォームで一時的にアクセスが制限されています。しばらくしてから再度お試しください。",
    mediaTooLargeNote: "この動画はインポート可能なサイズ上限を超えています。元のリンクを保存しました。",
    podcastExclusiveUnavailableNote: "このエピソードはプラットフォーム限定配信のため、公開ポッドキャスト音声を取得できませんでした。公開ポッドキャストは通常どおり文字起こしできます。"
  },
  ko: {
    descriptionHeading: "설명",
    authorHeading: "작성자",
    hookHeading: "훅",
    transcriptHeading: "녹취록",
    unavailable: "가져올 수 없음",
    unknownAuthor: "알 수 없는 작성자",
    noSpeechSavedNote: "이 동영상에서 음성이나 화면 텍스트가 감지되지 않았습니다. 게시물 설명과 원본 링크를 저장했습니다.",
    noSpeechNoCaptionNote: "이 동영상에서 음성이나 화면 텍스트가 감지되지 않았습니다. 원본 링크를 저장했습니다.",
    photoNoTextNote: "이미지에서 읽을 수 있는 텍스트가 감지되지 않았습니다. 게시물 설명과 원본 링크를 저장했습니다.",
    photoNoTextNoCaptionNote: "이미지에서 읽을 수 있는 텍스트가 감지되지 않았습니다. 원본 링크를 저장했습니다.",
    loginRequiredNote: "이 게시물은 비공개이거나 접근이 제한되어 내용을 가져올 수 없습니다. 원본 링크를 저장했습니다.",
    liveStreamUnavailableNote: "진행 중인 라이브 방송입니다. 방송이 끝난 뒤 다시 시도해 주세요.",
    rateLimitedNote: "원본 플랫폼에서 일시적으로 접근을 제한하고 있습니다. 잠시 후 다시 시도해 주세요.",
    mediaTooLargeNote: "이 동영상은 가져오기 용량 제한을 초과했습니다. 원본 링크를 저장했습니다.",
    podcastExclusiveUnavailableNote: "이 에피소드는 플랫폼 독점 오디오라 공개 팟캐스트 피드로 가져올 수 없습니다. 공개 팟캐스트는 정상적으로 변환됩니다."
  },
  "pt-BR": {
    descriptionHeading: "Descrição",
    authorHeading: "Autor",
    hookHeading: "Gancho",
    transcriptHeading: "Transcrição",
    unavailable: "Indisponível",
    unknownAuthor: "Autor desconhecido",
    noSpeechSavedNote: "Não foi detectada fala nem texto na tela neste vídeo. A legenda da publicação e o link original foram salvos.",
    noSpeechNoCaptionNote: "Não foi detectada fala nem texto na tela neste vídeo. O link original foi salvo.",
    photoNoTextNote: "Não foi detectado texto legível nas imagens. A legenda da publicação e o link original foram salvos.",
    photoNoTextNoCaptionNote: "Não foi detectado texto legível nas imagens. O link original foi salvo.",
    loginRequiredNote: "Esta publicação é privada ou restrita e não pode ser acessada publicamente. O link original foi salvo.",
    liveStreamUnavailableNote: "Esta transmissão ao vivo ainda está em andamento. Tente importar novamente quando ela terminar.",
    rateLimitedNote: "A plataforma de origem está limitando o acesso temporariamente. Tente novamente mais tarde.",
    mediaTooLargeNote: "Este vídeo excede o limite de tamanho para importação. O link original foi salvo.",
    podcastExclusiveUnavailableNote: "Este episódio é exclusivo da plataforma e não está disponível em um feed público de podcast. Podcasts públicos funcionam normalmente."
  },
  "pt-PT": {
    descriptionHeading: "Descrição",
    authorHeading: "Autor",
    hookHeading: "Gancho",
    transcriptHeading: "Transcrição",
    unavailable: "Indisponível",
    unknownAuthor: "Autor desconhecido",
    noSpeechSavedNote: "Não foi detetada fala nem texto no ecrã neste vídeo. A descrição da publicação e a ligação original foram guardadas.",
    noSpeechNoCaptionNote: "Não foi detetada fala nem texto no ecrã neste vídeo. A ligação original foi guardada.",
    photoNoTextNote: "Não foi detetado texto legível nas imagens. A descrição da publicação e a ligação original foram guardadas.",
    photoNoTextNoCaptionNote: "Não foi detetado texto legível nas imagens. A ligação original foi guardada.",
    loginRequiredNote: "Esta publicação é privada ou restrita e não pode ser acedida publicamente. A ligação original foi guardada.",
    liveStreamUnavailableNote: "Esta transmissão em direto ainda está a decorrer. Tente importar novamente quando terminar.",
    rateLimitedNote: "A plataforma de origem está a limitar temporariamente o acesso. Tente novamente mais tarde.",
    mediaTooLargeNote: "Este vídeo excede o limite de tamanho para importação. A ligação original foi guardada.",
    podcastExclusiveUnavailableNote: "Este episódio é exclusivo da plataforma e não está disponível num feed público de podcast. Os podcasts públicos funcionam normalmente."
  },
  "zh-Hans": {
    descriptionHeading: "描述",
    authorHeading: "作者",
    hookHeading: "开场钩子",
    transcriptHeading: "转写文字",
    unavailable: "无法获取",
    unknownAuthor: "未知作者",
    noSpeechSavedNote: "该视频未检测到语音对白或屏幕文字，已为你保存原帖文案与来源链接。",
    noSpeechNoCaptionNote: "该视频未检测到语音对白或屏幕文字，已为你保存来源链接。",
    photoNoTextNote: "该图文帖的图片中未检测到可读文字，已为你保存原帖文案与来源链接。",
    photoNoTextNoCaptionNote: "该图文帖的图片中未检测到可读文字，已为你保存来源链接。",
    loginRequiredNote: "该内容为私密或受限帖子，无法公开读取，已为你保留来源链接。",
    liveStreamUnavailableNote: "该直播尚未结束，结束后再试即可导入文字。",
    rateLimitedNote: "来源平台暂时限制访问，请稍后重试。",
    mediaTooLargeNote: "该视频体积超过导入上限，已为你保留来源链接。",
    podcastExclusiveUnavailableNote: "这期节目属于平台独家加密音频，暂无法读取公开音频流；其他公开播客均可正常转写。"
  },
  "zh-Hant": {
    descriptionHeading: "描述",
    authorHeading: "作者",
    hookHeading: "開場鉤子",
    transcriptHeading: "轉寫文字",
    unavailable: "無法取得",
    unknownAuthor: "未知作者",
    noSpeechSavedNote: "這支影片未偵測到語音對白或畫面文字，已為你保存原貼文內容與來源連結。",
    noSpeechNoCaptionNote: "這支影片未偵測到語音對白或畫面文字，已為你保存來源連結。",
    photoNoTextNote: "這則圖文貼文的圖片中未偵測到可讀文字，已為你保存原貼文內容與來源連結。",
    photoNoTextNoCaptionNote: "這則圖文貼文的圖片中未偵測到可讀文字，已為你保存來源連結。",
    loginRequiredNote: "這則內容為私密或受限貼文，無法公開讀取，已為你保留來源連結。",
    liveStreamUnavailableNote: "這場直播尚未結束，結束後再試即可匯入文字。",
    rateLimitedNote: "來源平台暫時限制存取，請稍後再試。",
    mediaTooLargeNote: "這支影片大小超過匯入上限，已為你保留來源連結。",
    podcastExclusiveUnavailableNote: "這期節目屬於平台獨家加密音訊，暫無法讀取公開音訊串流；其他公開 Podcast 皆可正常轉寫。"
  }
};

export function normalizeLinkImportContentLocale(locale?: string | null): LinkImportContentLocale {
  const normalized = locale?.trim().replace(/_/g, "-");
  if (!normalized) return "en";

  const lowercased = normalized.toLowerCase();
  if (lowercased.startsWith("zh-")) {
    const subtags = lowercased.split("-");
    if (subtags.includes("hant") || subtags.some((item) => ["tw", "hk", "mo"].includes(item))) {
      return "zh-Hant";
    }
    return "zh-Hans";
  }

  if (lowercased === "pt" || lowercased.startsWith("pt-")) {
    const subtags = lowercased.split("-");
    return subtags.slice(1).some((item) => ["pt", "ao", "mz", "cv", "gw", "st", "tl"].includes(item))
      ? "pt-PT"
      : "pt-BR";
  }

  const baseLanguage = lowercased.split("-")[0];
  return supportedLinkImportContentLocales.find((item) => item === baseLanguage) ?? "en";
}

export function linkImportContentStrings(locale?: string | null): LinkImportContentStrings {
  return stringsByLocale[normalizeLinkImportContentLocale(locale)];
}

export function preferredLanguageFromHeader(
  header: string | string[] | undefined
): string | undefined {
  const rawValue = Array.isArray(header) ? header[0] : header;
  return rawValue
    ?.split(",")[0]
    ?.split(";")[0]
    ?.trim() || undefined;
}
