// 페이지에 늦게 진입해도 같은 우선순위의 모니터 스타일을 덮어쓰지 않도록 기본 CSS를 먼저 불러온다.
import.meta.glob(['../layouts/**/*.css', '../components/**/*.css', '../pages/**/*.css'], { eager: true })
