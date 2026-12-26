document.getElementById('searchBtn').addEventListener('click', async () => {
  const query = document.getElementById('searchInput').value.trim();
  if (!query) return;

  const response = await fetch(`/api/progress`);
  const data = await response.json();
  const record = data.find(
    (r) => r.job_card.toLowerCase() === query.toLowerCase() || r.plate_number.toLowerCase() === query.toLowerCase()
  );

  const resultDiv = document.getElementById('result');
  const notFoundDiv = document.getElementById('notFound');

  if (record) {
    document.getElementById('jobCard').textContent = record.job_card;
    document.getElementById('plateNumber').textContent = record.plate_number;
    document.getElementById('status').textContent = record.current_status;
    document.getElementById('stage').textContent = record.current_stage;
    document.getElementById('worker').textContent = record.assigned_worker;
    resultDiv.classList.remove('hidden');
    notFoundDiv.classList.add('hidden');
  } else {
    resultDiv.classList.add('hidden');
    notFoundDiv.classList.remove('hidden');
  }
});
