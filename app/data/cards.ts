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
  "group": "생활·비상"
 },
 {
  "no": 18,
  "topic": "셔틀",
  "en": "Excuse me, where is the CES shuttle stop?",
  "say": "익스큐즈 미, 웨어 이즈 더 씨이에스 셔틀 스탑?",
  "ko": "실례합니다, CES 셔틀 정류장은 어디인가요?",
  "group": "생활·비상"
 },
 {
  "no": 19,
  "topic": "화장실",
  "en": "Excuse me, where is the nearest restroom?",
  "say": "익스큐즈 미, 웨어 이즈 더 니어리스트 레스트룸?",
  "ko": "실례합니다, 가장 가까운 화장실은 어디인가요?",
  "group": "생활·비상"
 },
 {
  "no": 20,
  "topic": "비상",
  "en": "I need help. Please call 911.",
  "say": "아이 니드 헬프. 플리즈 콜 나인 원 원.",
  "ko": "도와주세요. 911에 전화해 주세요.",
  "group": "생활·비상"
 }
];
export const CARD_GROUPS = ["기본", "현장 확인", "대화", "생활·비상"];
