// Representative question cards (design appendix E). Public, built into the app, shown offline.
export interface QCard { no: number; group: string; topic: string; en: string; say: string; ko: string }
export const CARDS: QCard[] = [
 {
  "no": 1,
  "topic": "용도",
  "en": "Hi! What does this do?",
  "say": "하이! 왓 더즈 디스 두?",
  "ko": "이것은 어떤 기능을 하나요?",
  "group": "기본"
 },
 {
  "no": 2,
  "topic": "시연",
  "en": "Can I see a live demo?",
  "say": "캔 아이 씨 어 라이브 데모?",
  "ko": "실제 시연을 볼 수 있을까요?",
  "group": "기본"
 },
 {
  "no": 3,
  "topic": "촬영",
  "en": "May I take a photo of this?",
  "say": "메이 아이 테이크 어 포토 오브 디스?",
  "ko": "사진을 찍어도 될까요?",
  "group": "기본"
 },
 {
  "no": 4,
  "topic": "녹음",
  "en": "May I record audio, just for our internal notes?",
  "say": "메이 아이 리코드 오디오, 저스트 포 아워 인터널 노우츠?",
  "ko": "내부 기록용으로만 음성 녹음해도 될까요?",
  "group": "기본"
 },
 {
  "no": 5,
  "topic": "소개",
  "en": "We're from K-water Tech in Korea. We work on water infrastructure.",
  "say": "위어 프롬 케이 워터 테크 인 코리아. 위 워크 온 워터 인프라스트럭처.",
  "ko": "저희는 한국의 케이워터기술입니다. 물 인프라 분야 기업입니다.",
  "group": "기본"
 },
 {
  "no": 6,
  "topic": "실적",
  "en": "Do you have water utility or public-sector customers?",
  "say": "두 유 해브 워터 유틸리티 오어 퍼블릭 섹터 커스터머즈?",
  "ko": "수도 사업자나 공공 분야 고객이 있나요?",
  "group": "현장 확인"
 },
 {
  "no": 7,
  "topic": "실증",
  "en": "Could we test this at a dam or a water treatment plant?",
  "say": "쿠드 위 테스트 디스 앳 어 댐 오어 어 워터 트리트먼트 플랜트?",
  "ko": "댐이나 정수장에서 시험해 볼 수 있을까요?",
  "group": "현장 확인"
 },
 {
  "no": 8,
  "topic": "비용",
  "en": "What does a pilot project usually cost?",
  "say": "왓 더즈 어 파일럿 프로젝트 유주얼리 코스트?",
  "ko": "시범 사업 비용은 보통 얼마인가요?",
  "group": "현장 확인"
 },
 {
  "no": 9,
  "topic": "근거",
  "en": "Do you have third-party test results?",
  "say": "두 유 해브 서드 파티 테스트 리절츠?",
  "ko": "제3자 시험 결과가 있나요?",
  "group": "현장 확인"
 },
 {
  "no": 10,
  "topic": "보안",
  "en": "Can it run offline on a closed network?",
  "say": "캔 잇 런 오프라인 온 어 클로우즈드 네트워크?",
  "ko": "인터넷 없는 폐쇄망에서도 운영되나요?",
  "group": "현장 확인"
 },
 {
  "no": 11,
  "topic": "국내 지원",
  "en": "Do you have a partner or support team in Korea?",
  "say": "두 유 해브 어 파트너 오어 서포트 팀 인 코리아?",
  "ko": "한국에 협력사나 지원 조직이 있나요?",
  "group": "현장 확인"
 },
 {
  "no": 12,
  "topic": "자료",
  "en": "Could you email us a brochure and your contact info?",
  "say": "쿠드 유 이메일 어스 어 브로슈어 앤드 유어 칸택트 인포?",
  "ko": "브로슈어와 연락처를 이메일로 보내 주실 수 있나요?",
  "group": "현장 확인"
 },
 {
  "no": 13,
  "topic": "다시 듣기",
  "en": "Sorry, could you say that again more slowly?",
  "say": "쏘리, 쿠드 유 세이 댓 어게인 모어 슬로울리?",
  "ko": "죄송하지만 천천히 다시 말씀해 주시겠어요?",
  "group": "대화"
 },
 {
  "no": 14,
  "topic": "적어 주기",
  "en": "Could you write it down here?",
  "say": "쿠드 유 라이트 잇 다운 히어?",
  "ko": "여기에 적어 주시겠어요?",
  "group": "대화"
 },
 {
  "no": 15,
  "topic": "명함",
  "en": "Here's my card. May I have yours?",
  "say": "히어즈 마이 카드. 메이 아이 해브 유어즈?",
  "ko": "제 명함입니다. 명함을 받을 수 있을까요?",
  "group": "대화"
 },
 {
  "no": 16,
  "topic": "마무리",
  "en": "Thank you for your time. We will follow up by email.",
  "say": "땡큐 포 유어 타임. 위 윌 팔로우 업 바이 이메일.",
  "ko": "시간 내 주셔서 감사합니다. 이메일로 다시 연락드리겠습니다.",
  "group": "대화"
 },
 {
  "no": 17,
  "topic": "택시",
  "en": "Las Vegas Convention Center, West Hall, please.",
  "say": "라스 베이거스 컨벤션 센터, 웨스트 홀, 플리즈.",
  "ko": "라스베이거스 컨벤션 센터 웨스트 홀로 가 주세요.",
  "group": "이동·식사"
 },
 {
  "no": 18,
  "topic": "셔틀",
  "en": "Excuse me, where is the CES shuttle stop?",
  "say": "익스큐즈 미, 웨어 이즈 더 씨이에스 셔틀 스탑?",
  "ko": "실례합니다, CES 셔틀 정류장은 어디인가요?",
  "group": "이동·식사"
 },
 {
  "no": 19,
  "topic": "화장실",
  "en": "Excuse me, where is the nearest restroom?",
  "say": "익스큐즈 미, 웨어 이즈 더 니어리스트 레스트룸?",
  "ko": "실례합니다, 가장 가까운 화장실은 어디인가요?",
  "group": "이동·식사"
 },
 {
  "no": 20,
  "topic": "비상",
  "en": "I need help. Please call 911.",
  "say": "아이 니드 헬프. 플리즈 콜 나인 원 원.",
  "ko": "도와주세요. 911에 전화해 주세요.",
  "group": "생활·비상"
 },
 {
  "no": 21,
  "topic": "데이터",
  "en": "What data does it need, and who owns the data?",
  "say": "왓 데이터 더즈 잇 니드, 앤 후 오운즈 더 데이터?",
  "ko": "어떤 데이터가 필요하고, 데이터 소유권은 누구에게 있나요?",
  "group": "현장 확인"
 },
 {
  "no": 22,
  "topic": "정확도",
  "en": "How accurate is it in the field?",
  "say": "하우 애큐럿 이즈 잇 인 더 필드?",
  "ko": "실제 현장 조건에서 정확도는 어느 정도인가요?",
  "group": "현장 확인"
 },
 {
  "no": 23,
  "topic": "연동",
  "en": "Does it integrate with our existing systems, like SCADA?",
  "say": "더즈 잇 인티그레이트 위드 아워 이그지스팅 시스템즈, 라이크 스케이더?",
  "ko": "기존 시스템(SCADA 등)과 연동되나요?",
  "group": "현장 확인"
 },
 {
  "no": 24,
  "topic": "유지보수",
  "en": "Who handles maintenance and updates?",
  "say": "후 핸들즈 메인터넌스 앤 업데이츠?",
  "ko": "유지보수와 업데이트는 누가 하나요?",
  "group": "현장 확인"
 },
 {
  "no": 25,
  "topic": "출시",
  "en": "Is this on the market now, or still in development?",
  "say": "이즈 디스 온 더 마켓 나우, 오어 스틸 인 디벨롭먼트?",
  "ko": "지금 판매 중인가요, 아직 개발 중인가요?",
  "group": "현장 확인"
 },
 {
  "no": 26,
  "topic": "인증",
  "en": "Does it have any safety or security certifications?",
  "say": "더즈 잇 해브 애니 세이프티 오어 시큐리티 서티피케이션즈?",
  "ko": "안전·보안 인증이 있나요?",
  "group": "현장 확인"
 },
 {
  "no": 27,
  "topic": "협력",
  "en": "Are you open to a partnership with a Korean public-sector company?",
  "say": "아 유 오픈 투 어 파트너십 위드 어 코리안 퍼블릭 섹터 컴퍼니?",
  "ko": "한국 공기업과 협력할 의향이 있나요?",
  "group": "사업·협력"
 },
 {
  "no": 28,
  "topic": "담당자",
  "en": "Who is the right person to contact about partnerships?",
  "say": "후 이즈 더 라잇 퍼슨 투 컨택트 어바웃 파트너십스?",
  "ko": "협력 문의는 누구에게 하면 되나요?",
  "group": "사업·협력"
 },
 {
  "no": 29,
  "topic": "가격 방식",
  "en": "Is it a one-time purchase or a subscription?",
  "say": "이즈 잇 어 원 타임 퍼처스 오어 어 서브스크립션?",
  "ko": "일시 구매 방식인가요, 구독 방식인가요?",
  "group": "사업·협력"
 },
 {
  "no": 30,
  "topic": "후속 회의",
  "en": "Could we set up a video call after CES?",
  "say": "쿠드 위 셋 업 어 비디오 콜 애프터 씨이에스?",
  "ko": "CES 이후에 화상 회의를 잡을 수 있을까요?",
  "group": "사업·협력"
 },
 {
  "no": 31,
  "topic": "고객 사례",
  "en": "Could you share a case study from a customer like us?",
  "say": "쿠드 유 셰어 어 케이스 스터디 프롬 어 커스터머 라이크 어스?",
  "ko": "저희와 비슷한 고객의 사례를 알려 줄 수 있나요?",
  "group": "사업·협력"
 },
 {
  "no": 32,
  "topic": "확인",
  "en": "Let me make sure I understood correctly.",
  "say": "렛 미 메이크 슈어 아이 언더스투드 커렉틀리.",
  "ko": "제가 제대로 이해했는지 확인할게요.",
  "group": "대화"
 },
 {
  "no": 33,
  "topic": "번역 앱",
  "en": "Is it okay if I use a translation app?",
  "say": "이즈 잇 오케이 이프 아이 유즈 어 트랜슬레이션 앱?",
  "ko": "번역 앱을 써도 괜찮을까요?",
  "group": "대화"
 },
 {
  "no": 34,
  "topic": "잠시만",
  "en": "One moment, please. I'll ask my colleague.",
  "say": "원 모먼트, 플리즈. 아일 애스크 마이 칼리그.",
  "ko": "잠시만요. 동료에게 물어볼게요.",
  "group": "대화"
 },
 {
  "no": 35,
  "topic": "QR 코드",
  "en": "Can I get the details from a QR code?",
  "say": "캔 아이 겟 더 디테일즈 프롬 어 큐알 코드?",
  "ko": "자세한 내용을 QR 코드로 받을 수 있나요?",
  "group": "대화"
 },
 {
  "no": 36,
  "topic": "셔틀 노선",
  "en": "Which shuttle goes to the Venetian Expo?",
  "say": "위치 셔틀 고우즈 투 더 버니션 엑스포?",
  "ko": "베네시안 엑스포로 가는 셔틀은 어느 것인가요?",
  "group": "이동·식사"
 },
 {
  "no": 37,
  "topic": "걸리는 시간",
  "en": "How long does it take to walk there?",
  "say": "하우 롱 더즈 잇 테이크 투 웍 데어?",
  "ko": "거기까지 걸어서 얼마나 걸리나요?",
  "group": "이동·식사"
 },
 {
  "no": 38,
  "topic": "길 묻기",
  "en": "Excuse me, how do I get to Hall G?",
  "say": "익스큐즈 미, 하우 두 아이 겟 투 홀 지?",
  "ko": "실례합니다, 홀 G에 어떻게 가나요?",
  "group": "이동·식사"
 },
 {
  "no": 39,
  "topic": "식당",
  "en": "Is there a place to eat nearby?",
  "say": "이즈 데어 어 플레이스 투 이잇 니어바이?",
  "ko": "근처에 식사할 곳이 있나요?",
  "group": "이동·식사"
 },
 {
  "no": 40,
  "topic": "주문",
  "en": "I'd like this one to go, please.",
  "say": "아이드 라이크 디스 원 투 고우, 플리즈.",
  "ko": "이걸로 포장해 주세요.",
  "group": "이동·식사"
 },
 {
  "no": 41,
  "topic": "카드 결제",
  "en": "Can I pay with a card?",
  "say": "캔 아이 페이 위드 어 카드?",
  "ko": "카드로 계산할 수 있나요?",
  "group": "이동·식사"
 },
 {
  "no": 42,
  "topic": "영수증",
  "en": "Could I get a receipt, please?",
  "say": "쿠드 아이 겟 어 리시트, 플리즈?",
  "ko": "영수증 주시겠어요?",
  "group": "이동·식사"
 },
 {
  "no": 43,
  "topic": "짐 보관",
  "en": "Is there a coat or bag check?",
  "say": "이즈 데어 어 코트 오어 백 체크?",
  "ko": "외투·가방 보관소가 있나요?",
  "group": "이동·식사"
 },
 {
  "no": 44,
  "topic": "분실",
  "en": "I lost my phone. Where is the lost and found?",
  "say": "아이 로스트 마이 폰. 웨어 이즈 더 로스트 앤 파운드?",
  "ko": "휴대폰을 잃어버렸어요. 분실물 센터가 어디인가요?",
  "group": "생활·비상"
 },
 {
  "no": 45,
  "topic": "몸이 아파요",
  "en": "I don't feel well. Is there a first aid station?",
  "say": "아이 돈트 피일 웰. 이즈 데어 어 퍼스트 에이드 스테이션?",
  "ko": "몸이 안 좋아요. 응급 처치소가 있나요?",
  "group": "생활·비상"
 },
 {
  "no": 46,
  "topic": "일행",
  "en": "Excuse me, I got separated from my group. Could I use your phone for a quick call?",
  "say": "익스큐즈 미, 아이 갓 세퍼레이티드 프롬 마이 그룹. 쿠드 아이 유즈 유어 폰 포어 어 퀵 콜?",
  "ko": "실례합니다. 일행과 떨어졌어요. 잠깐 전화를 써도 될까요?",
  "group": "생활·비상"
 }
];
export const CARD_GROUPS = ["기본", "현장 확인", "사업·협력", "대화", "이동·식사", "생활·비상"];
