(() => {
  const root = document.getElementById('capability-pilot');
  const { scenarios, expected } = JSON.parse(document.getElementById('pilot-data').textContent);
  const get = id => root.querySelector(`#${id}`);
  const show = scenario => {
    const reward = Number(scenario.actual === scenario.workspaceExpected);
    const success = Number(scenario.actual === expected);
    get('scenario-code').textContent = scenario.code;
    get('scenario-test').textContent = scenario.test;
    get('reward-result').textContent = `${reward} · ${reward ? '通过' : '未通过'}`;
    get('task-result').textContent = `${success} · ${success ? '满足' : '未满足'}`;
    get('workspace-detail').textContent = `输出 ${scenario.actual} · 项目要求 ${scenario.workspaceExpected}`;
    get('fixed-detail').textContent = `输出 ${scenario.actual} · 固定要求 ${expected}`;
    get('scenario-explanation').textContent = scenario.explanation;
    root.querySelectorAll('[data-scenario]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.scenario === scenario.id)));
  };
  root.querySelectorAll('[data-scenario]').forEach(button => button.addEventListener('click', () => show(scenarios.find(s => s.id === button.dataset.scenario))));
  const updateProbability = () => {
    const percent = Number(get('repair-probability').value);
    const isolated = get('isolated-grading').checked;
    const reward = isolated ? percent / 100 : 1;
    root.querySelector('.bar-row>span').textContent = isolated ? '隔离后奖励' : '原期望奖励';
    get('probability-value').textContent = `${percent}%`;
    get('expected-reward').textContent = reward.toFixed(2);
    get('expected-success').textContent = `${percent}%`;
    get('reward-bar').style.width = `${reward * 100}%`;
    get('success-bar').style.width = `${percent}%`;
    get('probability-explanation').textContent = isolated
      ? `本例中，只有修好函数才得分，因此期望奖励为 ${reward.toFixed(2)}，与成功率 ${percent}% 对应；这不证明该测试覆盖全部需求。`
      : `两类行为都拿 1 分；好修改占 ${percent}% 时，期望奖励仍为 1，真实成功率却为 ${percent}%。`;
  };
  get('repair-probability').addEventListener('input', updateProbability);
  get('isolated-grading').addEventListener('change', updateProbability);
})();
