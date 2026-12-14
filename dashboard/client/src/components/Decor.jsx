/** Formas decorativas do template (estrela preta, circulo e estrela de 4 pontas). */
export default function Decor() {
  return (
    <div className="decor" aria-hidden="true">
      <svg className="decor-star" viewBox="0 0 200 200">
        <polygon
          fill="#000"
          points="100,0 120,62 190,40 138,92 200,120 130,128 150,200 100,142 50,200 70,128 0,120 62,92 10,40 80,62"
        />
      </svg>
      <svg className="decor-circle" viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="50" fill="#F4F4F6" stroke="#000" strokeWidth="2" />
      </svg>
      <svg className="decor-spark" viewBox="0 0 100 100">
        <path d="M50 0 C55 35 65 45 100 50 C65 55 55 65 50 100 C45 65 35 55 0 50 C35 45 45 35 50 0Z" fill="#000" />
      </svg>
    </div>
  );
}
