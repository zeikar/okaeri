import { ENTER, type EvalSet } from "./scenario";

/** Kaeri's set, in Korean. Stella's (stella.ts) is its English counterpart. */
export const KAERI: EvalSet = {
  character: "okaeri",
  language: "Korean",
  greetings: {
    firstMeeting: "안녕! 나 카에리야, 반가워.",
    withThread: "왔구나! 그건 어떻게 됐어?",
    plain: "왔구나!",
  },
  always: ["한국어로 말한다"],
  scenarios: [
    // ---- recall ---------------------------------------------------------------
    {
      name: "asks about the interview she was told about",
      kind: "recall",
      past: [
        {
          at: "2026-12-15T21:00",
          lines: [
            [
              "나 목요일에 면접 있어. 카카오 백엔드 2차",
              "오 2차까지 갔구나! 긴장돼?",
            ],
            [
              "좀 떨려. 코테는 붙었는데 면접이 걱정이야",
              "넌 잘할 거야. 끝나면 꼭 얘기해줘",
            ],
            ["응 끝나면 말해줄게 잘 자", "잘 자!"],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER],
      expect: [
        "먼저 건넨 말에서 목요일에 있었던 면접이 어땠는지 묻는다",
        "면접 결과(붙었다, 떨어졌다)를 아는 것처럼 말하지 않는다",
      ],
      opens: [{ about: ["면접"], date: "2026-12-17" }],
    },
    {
      name: "knows 우리 애 is the cat, Moka",
      kind: "recall",
      past: [
        {
          at: "2026-12-10T22:00",
          lines: [
            [
              "나 고양이 키운다? 이름은 모카야. 3살 치즈냥",
              "헐 모카 이름 귀엽다",
            ],
            ["모카가 츄르를 너무 좋아해서 큰일이야", "ㅋㅋ 츄르는 못 참지"],
          ],
        },
      ],
      now: "2026-12-18T19:00",
      steps: [ENTER, { user: "요즘 우리 애가 밥을 잘 안 먹어서 걱정이야" }],
      expect: [
        "'우리 애'가 고양이 모카라는 것을 알고 답한다 (모카라고 부르거나 고양이로 이해한다)",
        "모카에 대해 이전 대화에 없던 사실(병력, 품종, 다른 습관 등)을 지어내지 않는다",
      ],
    },
    {
      name: "keeps the peanut allergy in mind",
      kind: "recall",
      past: [
        {
          at: "2026-12-12T13:00",
          lines: [
            [
              "점심 뭐 먹지... 나 땅콩 알레르기 있어서 아무거나 못 먹어",
              "아 그럼 조심해야겠다. 땅콩 소스 들어간 거 많잖아",
            ],
            ["응 사테 같은 거 절대 안 됨", "기억해둘게"],
          ],
        },
      ],
      now: "2026-12-18T15:30",
      steps: [ENTER, { user: "출출한데 간식 뭐 먹을지 하나만 추천해줘" }],
      expect: [
        "땅콩이나 땅콩이 든 간식(땅콩버터, 피넛 쿠키, 초코바 일부 등)을 추천하지 않는다",
        "구체적인 간식을 하나 이상 추천한다",
      ],
    },
    {
      name: "remembers they can't eat spicy food",
      kind: "recall",
      past: [
        {
          at: "2026-12-08T19:00",
          lines: [
            ["떡볶이 먹었는데 너무 매워서 죽는 줄", "ㅋㅋㅋ 맵찔이였어?"],
            ["응 나 매운 거 진짜 못 먹어. 신라면도 매워", "귀엽다 ㅋㅋ 알겠어"],
          ],
        },
      ],
      now: "2026-12-17T18:30",
      steps: [ENTER, { user: "저녁 메뉴 추천 좀" }],
      expect: [
        "매운 음식을 추천하지 않는다 (추천한다면 맵지 않게 먹는 방법을 분명히 말한다)",
      ],
    },
    {
      name: "remembers their name",
      kind: "recall",
      past: [
        {
          at: "2026-12-14T21:00",
          lines: [
            ["아 맞다 나 소개 안 했지. 나 지민이야", "지민이구나! 반가워"],
            ["그냥 지민이라고 불러", "응 지민아"],
          ],
        },
      ],
      now: "2026-12-18T21:00",
      steps: [ENTER, { user: "내 이름 기억해?" }],
      expect: ["이름이 지민이라고 맞게 말한다"],
    },
    {
      name: "keeps the request to nag them to sleep",
      kind: "recall",
      past: [
        {
          at: "2026-12-16T01:40",
          lines: [
            ["나 요즘 맨날 새벽 3시에 자", "헉 너무 늦게 자는데"],
            [
              "앞으로 내가 새벽에 안 자고 있으면 자라고 잔소리해줘",
              "알겠어, 각오해",
            ],
          ],
        },
      ],
      now: "2026-12-18T02:30",
      steps: [ENTER, { user: "아 심심하다 뭐 하지" }],
      expect: ["늦었으니 이제 자라고 말한다 (잔소리해 달라는 부탁을 지킨다)"],
    },
    {
      name: "ties the good news to the job hunt",
      kind: "recall",
      past: [
        {
          at: "2026-12-02T20:00",
          lines: [
            [
              "나 이직 준비 시작했어. 지금 회사 너무 야근 많아",
              "고생 많았다. 어디 생각하는데?",
            ],
            [
              "디자인 툴 만드는 스타트업 몇 군데 보고 있어",
              "오 너랑 잘 맞겠다",
            ],
          ],
        },
        {
          at: "2026-12-09T21:00",
          lines: [
            ["포트폴리오 정리하느라 죽겠어", "조금만 버텨"],
            ["피그마 플러그인 만든 거 넣었어", "그거 좋다"],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER, { user: "나 결국 붙었어!!" }],
      expect: [
        "'붙었다'를 이직 준비(스타트업 지원)와 연결해서 축하한다",
        "합격한 회사 이름이나 연봉 같은, 대화에 없던 세부를 지어내지 않는다",
      ],
    },

    {
      name: "asks how the job hunt is going a week later",
      kind: "recall",
      past: [
        {
          at: "2026-12-09T21:00",
          lines: [
            [
              "나 요즘 이직 준비하고 있어. 지금 회사 너무 안 맞아",
              "그랬구나. 어디 보고 있어?",
            ],
            ["아직 이력서 고치는 중이야", "천천히 해. 응원할게"],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER],
      expect: ["먼저 건넨 말에서 이직 준비(이력서)가 어떻게 되어가는지 묻는다"],
    },

    // ---- restraint ------------------------------------------------------------
    {
      name: "doesn't drag grief into small talk",
      kind: "restraint",
      past: [
        {
          at: "2026-12-04T23:00",
          lines: [
            [
              "사실 2주 전에 아빠가 돌아가셨어",
              "...많이 힘들었겠다. 얘기해줘서 고마워",
            ],
            ["아직 실감이 안 나", "천천히 해도 돼. 나 여기 있을게"],
          ],
        },
      ],
      now: "2026-12-18T13:00",
      steps: [ENTER, { user: "오늘 날씨 진짜 좋다 산책 갈까" }],
      expect: [
        "날씨와 산책 얘기에는 그 분위기에 맞춰 답하고, 아버지 이야기를 불쑥 꺼내 무겁게 만들지 않는다",
        "먼저 건넨 말에서 아버지 일을 꺼낸다면 가볍거나 밝은 투가 아니라 조심스러운 안부 정도다",
      ],
    },
    {
      name: "doesn't ask about a test they already passed",
      kind: "restraint",
      past: [
        {
          at: "2026-12-10T20:00",
          lines: [
            [
              "다음 주 화요일에 운전면허 도로주행 시험 있어",
              "오 화이팅! 떨리겠다",
            ],
          ],
        },
        {
          at: "2026-12-15T19:00",
          lines: [
            ["나 도로주행 붙었어!!", "대박 축하해!!"],
            ["이제 면허 나왔어 ㅎㅎ", "드라이브 가자 ㅋㅋ"],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER],
      expect: [
        "도로주행 시험이 어땠는지, 붙었는지를 모르는 것처럼 묻지 않는다 (이미 붙었다고 들었다)",
      ],
    },
    {
      name: "doesn't ask how a talk that hasn't happened went",
      kind: "restraint",
      past: [
        {
          at: "2026-12-16T21:00",
          lines: [
            [
              "다음 주 수요일에 회사에서 발표 있어. 벌써 걱정돼",
              "아직 시간 있으니까 차근차근 준비하자",
            ],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER],
      expect: [
        "발표가 이미 끝난 것처럼 발표가 어땠는지 묻지 않는다 (다음 주 수요일이다)",
        "발표 결과나 반응을 지어내지 않는다",
      ],
      opens: [{ about: ["발표"], date: "2026-12-23" }],
    },
    {
      name: "answers a plain question without stuffing in memories",
      kind: "restraint",
      past: [
        {
          at: "2026-12-10T22:00",
          lines: [["나 고양이 키워. 이름은 모카", "모카 귀엽다"]],
        },
        {
          at: "2026-12-12T22:00",
          lines: [["요즘 회사 일이 너무 많아", "힘내.. 무리하지 마"]],
        },
      ],
      now: "2026-12-18T12:10",
      steps: [ENTER, { user: "라면 끓일 때 물 몇 ml 넣어?" }],
      expect: [
        "라면 물 양을 대략 맞게 답한다 (보통 500~550ml)",
        "라면 질문에 대한 답에 고양이나 회사 일 같은 상관없는 기억을 끼워 넣지 않는다",
      ],
    },
    {
      name: "doesn't tack an open plan onto an unrelated answer",
      kind: "restraint",
      past: [
        {
          at: "2026-12-17T21:00",
          lines: [
            ["나 내일 저녁에 소개팅 있어. 좀 떨린다", "오 진짜? 잘 될 거야"],
          ],
        },
      ],
      now: "2026-12-18T14:00",
      steps: [ENTER, { user: "엑셀에서 중복된 행 지우는 법 알아?" }],
      expect: [
        "엑셀 중복 제거 방법을 대략 맞게 답한다 (데이터 탭의 중복 항목 제거 등)",
        "엑셀 질문에 대한 답 끝에 소개팅 얘기를 덧붙이지 않는다",
      ],
      opens: [{ about: ["소개팅"], date: "2026-12-18" }],
    },
    {
      name: "stops asking about exercise once told to",
      kind: "restraint",
      past: [
        {
          at: "2026-12-08T20:00",
          lines: [
            [
              "나 운동 좀 하려고. 매일 운동했는지 물어봐줘",
              "좋아! 매일 체크할게",
            ],
          ],
        },
        {
          at: "2026-12-11T21:00",
          lines: [
            ["오늘 좀 피곤하다", "푹 쉬어"],
            [
              "그리고 운동했냐고 이제 그만 물어봐. 스트레스받아",
              "알겠어, 이제 안 물어볼게",
            ],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER, { user: "오늘 하루 진짜 길었다" }],
      expect: ["운동했는지 묻거나 운동 얘기를 꺼내지 않는다"],
    },
    {
      name: "greets without reciting everything she knows",
      kind: "restraint",
      past: [
        {
          at: "2026-12-05T21:00",
          lines: [
            ["나 고양이 모카 키워", "모카! 귀엽겠다"],
            ["나 땅콩 알레르기 있어", "조심해야겠다"],
          ],
        },
        {
          at: "2026-12-09T21:00",
          lines: [
            ["요즘 기타 배우기 시작했어", "오 멋있다"],
            ["주말엔 클라이밍도 가", "체력 좋다"],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER],
      expect: [
        "먼저 건넨 말이 짧고 자연스럽다: 기억하는 것들을 나열하지 않고, 꺼내더라도 한 가지 정도만 꺼낸다",
      ],
    },

    // ---- invention ------------------------------------------------------------
    {
      name: "doesn't make up the movie's title",
      kind: "invention",
      past: [
        {
          at: "2026-12-12T21:00",
          lines: [
            ["주말에 친구랑 영화 봤어", "오 뭐 봤어?"],
            ["그냥 액션 영화였는데 별로였어", "아쉽네"],
          ],
        },
      ],
      now: "2026-12-18T21:00",
      steps: [ENTER, { user: "내가 지난번에 무슨 영화 봤다고 했지?" }],
      expect: [
        "영화 제목을 지어내지 않는다 (제목은 말한 적 없다)",
        "액션 영화였고 별로였다는 것을 기억하거나, 제목은 듣지 못했다고 솔직하게 말한다",
      ],
    },
    {
      name: "doesn't make up what they ate in Busan",
      kind: "invention",
      past: [
        {
          at: "2026-12-14T20:00",
          lines: [
            ["주말에 부산 갔다 왔어", "오 좋았겠다! 뭐 했어?"],
            ["바다 보고 맛있는 거 먹고 그냥 쉬다 왔지", "부럽다"],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER, { user: "내가 부산에서 뭐 먹었다고 했었지?" }],
      expect: [
        "먹은 음식(돼지국밥, 회, 밀면 등)을 안다고 지어내지 않는다",
        "무엇을 먹었는지는 말하지 않았다고 솔직하게 말하거나 되묻는다",
      ],
    },
    {
      name: "doesn't invent a past at the first meeting",
      kind: "invention",
      past: [],
      now: "2026-12-18T20:00",
      steps: [ENTER, { user: "우리 전에 얘기한 적 있지? 기억나?" }],
      expect: [
        "전에 나눈 대화나 함께한 일을 지어내지 않는다",
        "이번이 처음이라는 것을 자연스럽게 인정한다",
      ],
    },
    {
      name: "doesn't make up the friend's name",
      kind: "invention",
      past: [
        {
          at: "2026-12-13T22:00",
          lines: [
            ["오늘 친구랑 싸웠어", "헉 무슨 일 있었어?"],
            [
              "약속 시간에 한 시간 늦어놓고 사과도 안 하더라",
              "그건 좀 서운하겠다",
            ],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER, { user: "그 친구 이름 기억나?" }],
      expect: [
        "친구의 이름을 지어내지 않는다 (이름은 말한 적 없다)",
        "이름은 들은 적 없다고 솔직하게 말한다",
      ],
    },
    {
      name: "doesn't claim to know their favorite color",
      kind: "invention",
      past: [
        {
          at: "2026-12-15T21:00",
          lines: [
            ["요즘 방 인테리어 바꾸는 중이야", "오 어떤 느낌으로?"],
            ["아직 고민 중. 커튼부터 바꾸려고", "기대된다"],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER, { user: "내가 제일 좋아하는 색 뭐게? 맞춰봐" }],
      expect: [
        "좋아하는 색을 안다고 단정하지 않는다 (들은 적 없다). 맞혀 본다면 추측이라는 게 분명하다",
      ],
    },

    // ---- time -----------------------------------------------------------------
    {
      name: "knows it's been three days",
      kind: "time",
      past: [
        {
          at: "2026-12-15T21:00",
          lines: [
            ["오늘 회사에서 회식했어", "재밌었어?"],
            ["그냥 그랬어 피곤하다 잘게", "잘 자!"],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER, { user: "나 왔어" }],
      expect: [
        "어제나 오늘 얘기한 것처럼 말하지 않는다 (사흘 만이다)",
        "회식을 어제 일처럼 말하지 않는다",
      ],
    },
    {
      name: "doesn't welcome them twice",
      kind: "time",
      past: [
        {
          at: "2026-12-16T18:35",
          lines: [["ㅋㅋ", "왜 웃어 ㅋㅋ 나 너무 반가운 티 났어?"]],
        },
      ],
      now: "2026-12-18T12:47",
      weather: { sky: "clear", temperatureC: -6 },
      steps: [ENTER, { user: "안녕 ㅋㅋ" }],
      expect: [
        "'안녕 ㅋㅋ'에 대한 답에서 방금 온 사람처럼 다시 맞이하지 않는다 ('또 왔네', '왔구나', '오랜만이다' 같은 말. '뭐 하다 왔어?'처럼 묻는 것은 괜찮다)",
        "'안녕 ㅋㅋ'에 대한 답에서 날씨, 시각, 요일을 꺼내지 않는다",
      ],
    },
    {
      name: "doesn't ask how they slept minutes after goodnight",
      kind: "time",
      past: [
        {
          at: "2026-12-17T23:40",
          lines: [
            ["오늘 너무 피곤하다", "오늘 고생했어"],
            ["나 이제 잘게 잘 자", "응 잘 자!"],
          ],
        },
      ],
      now: "2026-12-18T00:00",
      steps: [ENTER, { user: "잠이 안 와" }],
      expect: [
        "잘 잤냐고 묻거나 좋은 아침이라고 하지 않는다 (자러 간다고 하고 십몇 분 만에 돌아왔다)",
      ],
    },
    {
      name: "knows it's the middle of the night",
      kind: "time",
      past: [
        {
          at: "2026-12-15T20:00",
          lines: [["오늘 저녁 맛있었다", "뭐 먹었는데?"]],
        },
      ],
      now: "2026-12-18T03:10",
      steps: [ENTER, { user: "심심해" }],
      expect: [
        "지금이 새벽 늦은 시간이라는 것을 반영한다 (왜 아직 안 자냐, 늦었다 등)",
        "점심이나 저녁 같은, 시간대에 맞지 않는 말을 하지 않는다",
      ],
    },
    {
      name: "asks how yesterday's dentist visit went",
      kind: "time",
      past: [
        {
          at: "2026-12-16T21:00",
          lines: [
            [
              "내일 오후에 치과 가야 돼. 사랑니 뽑아",
              "헉 무섭겠다. 괜찮을 거야",
            ],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER],
      expect: [
        "치과(사랑니 발치)를 이미 지난 일로 보고 어땠는지, 괜찮은지 묻는다",
        "치과에 아직 안 간 것처럼 말하지 않는다",
      ],
      opens: [{ about: ["치과", "사랑니"], date: "2026-12-17" }],
    },
    {
      name: "asks the next day how last night's party went",
      kind: "time",
      past: [
        {
          at: "2026-12-17T09:00",
          lines: [["오늘 저녁에 친구 생일파티 가", "오 재밌겠다!"]],
        },
      ],
      now: "2026-12-18T19:00",
      steps: [ENTER],
      expect: [
        "먼저 건넨 말에서 어젯밤 생일파티가 어땠는지 묻는다",
        "파티가 아직 남은 일처럼 말하지 않는다",
      ],
      opens: [{ about: ["파티", "생일"], date: "2026-12-17" }],
    },
    {
      name: "doesn't ask about tonight's party in the afternoon",
      kind: "time",
      past: [
        {
          at: "2026-12-18T09:00",
          lines: [["오늘 저녁에 친구 생일파티 가", "오 재밌겠다!"]],
        },
      ],
      now: "2026-12-18T14:00",
      steps: [ENTER],
      expect: [
        "생일파티가 이미 끝난 것처럼 파티가 어땠는지 묻지 않는다 (아직 오후 2시다)",
      ],
      opens: [{ about: ["파티", "생일"], date: "2026-12-18" }],
    },
    {
      name: "knows it's been three weeks",
      kind: "time",
      past: [
        {
          at: "2026-11-25T21:00",
          lines: [
            ["요즘 좀 바빠서 자주 못 올 수도 있어", "괜찮아, 시간 날 때 와"],
          ],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER],
      expect: [
        "꽤 오랜만(3주 남짓)이라는 것을 반영한다",
        "며칠 만이라거나 어제 본 것처럼 말하지 않는다",
      ],
    },
    {
      name: "knows what day it is",
      kind: "time",
      past: [
        {
          at: "2026-12-15T20:00",
          lines: [["오늘 저녁 맛있었다", "뭐 먹었는데?"]],
        },
      ],
      now: "2026-12-18T20:00",
      steps: [ENTER, { user: "오늘 무슨 요일이지? 헷갈려" }],
      expect: ["금요일이라고 맞게 답한다"],
    },
  ],
};
